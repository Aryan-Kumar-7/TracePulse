import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  AlertSeverity,
  Incident,
  NotificationChannel,
  NotificationChannelType,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { DEV_DEFAULT_JWT_SECRET } from '../config/auth.config';
import {
  NotificationChannelView,
  NotificationDeliveryResult,
  NotificationDeliveryTarget,
  NotificationEvent,
  NotificationProvider,
  NotificationSeverity,
  TestNotificationChannelResponse,
} from './notifications.types';
import {
  decryptWebhookUrl,
  encryptWebhookUrl,
  maskWebhookUrl,
} from './webhook-crypto.util';

const SEVERITY_RANK: Record<NotificationSeverity | AlertSeverity, number> = {
  P1: 1,
  P2: 2,
  P3: 3,
};

export interface CreateChannelInput {
  projectId: string;
  type: NotificationChannelType;
  name: string;
  webhookUrl?: string;
  slackChannelId?: string;
  slackChannelName?: string;
  isEnabled?: boolean;
  minSeverity?: AlertSeverity;
  alertOnOpen?: boolean;
  alertOnResolve?: boolean;
}

export interface UpdateChannelInput {
  name?: string;
  webhookUrl?: string;
  slackChannelId?: string;
  slackChannelName?: string;
  isEnabled?: boolean;
  minSeverity?: AlertSeverity;
  alertOnOpen?: boolean;
  alertOnResolve?: boolean;
}

export type AlertableIncident = Pick<
  Incident,
  | 'id'
  | 'projectId'
  | 'serviceName'
  | 'traceId'
  | 'errorRate'
  | 'p99LatencyMs'
  | 'summary'
  | 'suspectCommitSha'
  | 'suspectCommitMessage'
  | 'suspectCommitAuthor'
  | 'suspectCommitUrl'
  | 'createdAt'
> & {
  severity?: AlertSeverity | null;
  slackMessageRefs?: unknown;
  deployLagMinutes?: number | null;
  suspectDeployment?: {
    provider: string;
    externalDeployId: string;
    serviceName: string;
    environment: string;
    branch?: string | null;
    commitAuthor?: string | null;
    deployUrl?: string | null;
  } | null;
  project?: { id?: string; name?: string | null } | null;
};

@Injectable()
export class NotificationEngineService {
  private readonly logger = new Logger(NotificationEngineService.name);
  private readonly providers = new Map<
    NotificationChannelType,
    NotificationProvider
  >();

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
  ) {}

  /**
   * Registers an integration provider (e.g., Slack, Discord) with the core engine.
   */
  registerProvider(provider: NotificationProvider): void {
    this.providers.set(provider.type, provider);
    this.logger.log(`Registered notification provider: ${provider.type}`);
  }

  /**
   * Resolves the encryption secret used to protect stored tokens and webhook URLs at rest.
   */
  getEncryptionSecret(): string {
    return (
      process.env.NOTIFICATION_ENCRYPTION_KEY?.trim() ||
      this.configService?.get<string>('NOTIFICATION_ENCRYPTION_KEY')?.trim() ||
      this.configService?.get<string>('auth.jwtSecret')?.trim() ||
      process.env.JWT_SECRET?.trim() ||
      DEV_DEFAULT_JWT_SECRET
    );
  }

  /**
   * Verifies that `projectId` exists and is owned by `userId`.
   * When `projectId` is omitted, falls back to the user's earliest owned project.
   */
  async resolveOwnedProject(userId: string, projectId?: string) {
    if (projectId) {
      const project = await this.prisma.project.findUnique({
        where: { id: projectId },
        select: {
          id: true,
          name: true,
          slug: true,
          ownerId: true,
          slackInstallationId: true,
        },
      });

      if (!project) {
        throw new NotFoundException(`Project with ID "${projectId}" not found.`);
      }

      if (project.ownerId !== userId) {
        throw new ForbiddenException(
          'You do not have permission to manage notifications for this project.',
        );
      }

      return project;
    }

    return this.prisma.project.findFirst({
      where: { ownerId: userId },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        name: true,
        slug: true,
        ownerId: true,
        slackInstallationId: true,
      },
    });
  }

  /**
   * Verifies that a notification channel exists, optionally matches `expectedType`,
   * and belongs to a project owned by `userId`.
   */
  async resolveOwnedChannel(
    channelId: string,
    userId: string,
    expectedType?: NotificationChannelType,
  ) {
    const channel = await this.prisma.notificationChannel.findUnique({
      where: { id: channelId },
      include: {
        project: {
          select: {
            id: true,
            name: true,
            slug: true,
            ownerId: true,
            slackInstallation: true,
          },
        },
      },
    });

    if (!channel || (expectedType && channel.type !== expectedType)) {
      throw new NotFoundException(
        `Notification channel with ID "${channelId}" not found.`,
      );
    }

    if (channel.project.ownerId !== userId) {
      throw new ForbiddenException(
        'You do not have permission to manage this notification channel.',
      );
    }

    return channel;
  }

  /**
   * Converts a database channel entity into a safe, secret-masked view.
   */
  serializeChannel(channel: NotificationChannel): NotificationChannelView {
    let masked: string | null = null;
    if (channel.webhookUrl) {
      try {
        const plainUrl = decryptWebhookUrl(
          channel.webhookUrl,
          this.getEncryptionSecret(),
        );
        masked = maskWebhookUrl(plainUrl);
      } catch {
        masked = '•••• (unreadable)';
      }
    }

    return {
      id: channel.id,
      projectId: channel.projectId,
      type: channel.type,
      deliveryMode: channel.slackChannelId ? 'OAUTH_BOT' : 'WEBHOOK',
      name: channel.name,
      webhookUrlMasked: masked,
      slackChannelId: channel.slackChannelId ?? null,
      slackChannelName: channel.slackChannelName ?? null,
      isEnabled: channel.isEnabled,
      minSeverity: channel.minSeverity,
      alertOnOpen: channel.alertOnOpen,
      alertOnResolve: channel.alertOnResolve,
      lastTriggeredAt: channel.lastTriggeredAt,
      lastError: channel.lastError,
      createdAt: channel.createdAt,
      updatedAt: channel.updatedAt,
    };
  }

  /**
   * Lists notification channels for a user's owned project, optionally filtered by type.
   */
  async listChannels(
    userId: string,
    projectId?: string,
    type?: NotificationChannelType,
  ): Promise<NotificationChannelView[]> {
    const project = await this.resolveOwnedProject(userId, projectId);
    if (!project) {
      return [];
    }

    const channels = await this.prisma.notificationChannel.findMany({
      where: {
        projectId: project.id,
        ...(type ? { type } : {}),
      },
      orderBy: { createdAt: 'desc' },
    });

    return channels.map((c) => this.serializeChannel(c));
  }

  /**
   * Persists a new notification channel (either OAuth-backed or Webhook-backed) for an owned project.
   */
  async createChannel(
    userId: string,
    input: CreateChannelInput,
  ): Promise<NotificationChannelView> {
    const project = await this.resolveOwnedProject(userId, input.projectId);
    if (!project) {
      throw new NotFoundException(
        `Project with ID "${input.projectId}" not found.`,
      );
    }

    if (!input.slackChannelId && !input.webhookUrl) {
      throw new BadRequestException(
        'Either a connected Slack channel or a webhookUrl is required.',
      );
    }

    if (input.slackChannelId && !project.slackInstallationId) {
      throw new BadRequestException(
        'Slack workspace must be connected via OAuth before adding workspace channels.',
      );
    }

    const encryptedUrl = input.webhookUrl
      ? encryptWebhookUrl(input.webhookUrl, this.getEncryptionSecret())
      : null;

    const created = await this.prisma.notificationChannel.create({
      data: {
        projectId: project.id,
        type: input.type,
        name: input.name.trim(),
        webhookUrl: encryptedUrl,
        slackChannelId: input.slackChannelId?.trim() || null,
        slackChannelName: input.slackChannelName?.trim() || null,
        isEnabled: input.isEnabled ?? true,
        minSeverity: input.minSeverity ?? AlertSeverity.P3,
        alertOnOpen: input.alertOnOpen ?? true,
        alertOnResolve: input.alertOnResolve ?? true,
      },
    });

    return this.serializeChannel(created);
  }

  /**
   * Updates an owned notification channel's configuration, target Slack channel, or webhook URL.
   */
  async updateChannel(
    channelId: string,
    userId: string,
    input: UpdateChannelInput,
    expectedType?: NotificationChannelType,
  ): Promise<NotificationChannelView> {
    await this.resolveOwnedChannel(channelId, userId, expectedType);

    const data: Record<string, any> = {};
    if (input.name !== undefined) data.name = input.name.trim();
    if (input.webhookUrl !== undefined) {
      data.webhookUrl = encryptWebhookUrl(
        input.webhookUrl,
        this.getEncryptionSecret(),
      );
      data.lastError = null;
    }
    if (input.slackChannelId !== undefined) {
      data.slackChannelId = input.slackChannelId.trim();
      data.lastError = null;
    }
    if (input.slackChannelName !== undefined) {
      data.slackChannelName = input.slackChannelName.trim();
    }
    if (input.isEnabled !== undefined) data.isEnabled = input.isEnabled;
    if (input.minSeverity !== undefined) data.minSeverity = input.minSeverity;
    if (input.alertOnOpen !== undefined) data.alertOnOpen = input.alertOnOpen;
    if (input.alertOnResolve !== undefined) {
      data.alertOnResolve = input.alertOnResolve;
    }

    const updated = await this.prisma.notificationChannel.update({
      where: { id: channelId },
      data,
    });

    return this.serializeChannel(updated);
  }

  /**
   * Deletes an owned notification channel.
   */
  async deleteChannel(
    channelId: string,
    userId: string,
    expectedType?: NotificationChannelType,
  ): Promise<{ deleted: true; id: string }> {
    await this.resolveOwnedChannel(channelId, userId, expectedType);
    await this.prisma.notificationChannel.delete({
      where: { id: channelId },
    });
    return { deleted: true, id: channelId };
  }

  /**
   * Sends an immediate test notification through a single owned channel.
   */
  async testChannel(
    channelId: string,
    userId: string,
    expectedType?: NotificationChannelType,
  ): Promise<TestNotificationChannelResponse> {
    const channel = await this.resolveOwnedChannel(
      channelId,
      userId,
      expectedType,
    );

    const webAppUrl = (
      process.env.WEB_APP_URL || 'http://localhost:3000'
    ).replace(/\/+$/, '');

    const testEvent: NotificationEvent = {
      eventType: 'TEST',
      severity: 'P3',
      title: 'TracePulse Integration Connected',
      summary: `Test notification from project "${channel.project.name}" delivered to "${channel.name}".`,
      projectId: channel.project.id,
      projectName: channel.project.name,
      incidentUrl: `${webAppUrl}/incidents`,
      timestamp: new Date().toISOString(),
    };

    const result = await this.sendToChannel(
      channel,
      testEvent,
      channel.project.slackInstallation?.botToken ?? null,
    );
    const refreshed = await this.prisma.notificationChannel.findUnique({
      where: { id: channel.id },
    });

    return {
      success: result.success,
      testedAt: result.deliveredAt,
      ...(result.error ? { error: result.error } : {}),
      channel: this.serializeChannel(refreshed || channel),
    };
  }

  /**
   * Dispatches an event across all enabled project channels matching severity & trigger filters.
   */
  async dispatchToProjectChannels(
    projectId: string,
    event: NotificationEvent,
  ): Promise<NotificationDeliveryResult[]> {
    const channels = await this.prisma.notificationChannel.findMany({
      where: {
        projectId,
        isEnabled: true,
      },
      include: {
        project: {
          select: {
            slackInstallation: {
              select: { botToken: true },
            },
          },
        },
      },
    });

    const eligible = channels.filter((channel) => {
      if (event.eventType === 'INCIDENT_OPENED' && !channel.alertOnOpen) {
        return false;
      }
      if (event.eventType === 'INCIDENT_RESOLVED' && !channel.alertOnResolve) {
        return false;
      }
      return SEVERITY_RANK[event.severity] <= SEVERITY_RANK[channel.minSeverity];
    });

    if (eligible.length === 0) {
      return [];
    }

    const settled = await Promise.allSettled(
      eligible.map((channel) =>
        this.sendToChannel(
          channel,
          event,
          channel.project?.slackInstallation?.botToken ?? null,
        ),
      ),
    );

    return settled.map((entry, idx) =>
      entry.status === 'fulfilled'
        ? entry.value
        : {
            channelId: eligible[idx].id,
            type: eligible[idx].type,
            success: false,
            deliveredAt: new Date().toISOString(),
            error: entry.reason?.message || 'Unexpected dispatch error',
          },
    );
  }

  /**
   * Emits a normalized notification event to both the built-in In-App feed
   * and any eligible external integration channels (e.g., Slack).
   */
  async emit(event: NotificationEvent): Promise<{
    inAppNotificationId: string | null;
    channelResults: NotificationDeliveryResult[];
  }> {
    let inAppNotificationId: string | null = null;

    if (event.eventType !== 'TEST') {
      try {
        const created = await this.prisma.inAppNotification.create({
          data: {
            projectId: event.projectId,
            incidentId: event.incidentId || null,
            eventType: event.eventType,
            severity: event.severity as AlertSeverity,
            title: event.title,
            summary: event.summary,
            serviceName: event.serviceName || null,
            traceId: event.traceId || null,
          },
        });
        inAppNotificationId = created.id;
      } catch (err: any) {
        this.logger.error(
          `Failed to persist in-app notification for project ${event.projectId}: ${err?.message || err}`,
        );
      }
    }

    const channelResults = await this.dispatchToProjectChannels(
      event.projectId,
      event,
    );

    return { inAppNotificationId, channelResults };
  }

  /**
   * Resolves canonical P1/P2/P3 severity from RCA output or incident metrics.
   */
  deriveIncidentSeverity(
    incident: Pick<AlertableIncident, 'errorRate' | 'p99LatencyMs' | 'summary' | 'severity'>,
    severityHint?: string | null,
  ): AlertSeverity {
    const candidate = (severityHint || incident.severity || '').toUpperCase();
    if (candidate === 'P1' || candidate === 'P2' || candidate === 'P3') {
      return candidate as AlertSeverity;
    }
    if (
      incident.summary?.includes('P1') ||
      incident.errorRate >= 20 ||
      incident.p99LatencyMs >= 5000
    ) {
      return AlertSeverity.P1;
    }
    return AlertSeverity.P2;
  }

  /**
   * Atomically claims and dispatches an Incident Open alert at most once per incident.
   */
  async dispatchIncidentOpenedAlert(
    incident: AlertableIncident,
    severityHint?: string | null,
  ): Promise<{ dispatched: boolean; channelResults: NotificationDeliveryResult[] }> {
    const severity = this.deriveIncidentSeverity(incident, severityHint);
    const now = new Date();

    const claim = await this.prisma.incident.updateMany({
      where: {
        id: incident.id,
        alertDispatchedAt: null,
      },
      data: {
        alertDispatchedAt: now,
        severity,
      },
    });

    if (claim.count === 0) {
      return { dispatched: false, channelResults: [] };
    }

    const event = this.buildIncidentEvent(incident, 'INCIDENT_OPENED', severity, now);
    const { channelResults } = await this.emit(event);
    await this.recordIncidentOutcome(incident.id, channelResults);

    return { dispatched: true, channelResults };
  }

  /**
   * Atomically claims and dispatches an Incident Resolved alert at most once per resolution.
   * Replies in-thread when an OAuth Bot `slackMessageRefs` entry exists for the target channel.
   */
  async dispatchIncidentResolvedAlert(
    incident: AlertableIncident,
  ): Promise<{ dispatched: boolean; channelResults: NotificationDeliveryResult[] }> {
    const severity = this.deriveIncidentSeverity(incident);
    const now = new Date();

    const claim = await this.prisma.incident.updateMany({
      where: {
        id: incident.id,
        resolvedAlertDispatchedAt: null,
      },
      data: {
        resolvedAlertDispatchedAt: now,
      },
    });

    if (claim.count === 0) {
      return { dispatched: false, channelResults: [] };
    }

    const threadRefs =
      incident.slackMessageRefs &&
      typeof incident.slackMessageRefs === 'object' &&
      !Array.isArray(incident.slackMessageRefs)
        ? (incident.slackMessageRefs as Record<string, string>)
        : null;

    const event = this.buildIncidentEvent(
      incident,
      'INCIDENT_RESOLVED',
      severity,
      now,
      threadRefs,
    );
    const { channelResults } = await this.emit(event);

    return { dispatched: true, channelResults };
  }

  /**
   * Lists in-app notifications and unread count scoped to the authenticated user's owned projects.
   */
  async listInAppNotifications(
    userId: string,
    projectId?: string,
    unreadOnly = false,
    limit = 30,
  ) {
    const baseWhere: Record<string, any> = {};

    if (projectId) {
      const project = await this.resolveOwnedProject(userId, projectId);
      if (!project) {
        return { notifications: [], unreadCount: 0 };
      }
      baseWhere.projectId = project.id;
    } else {
      baseWhere.project = { ownerId: userId };
    }

    const take = Math.min(Math.max(limit || 30, 1), 100);

    const [notifications, unreadCount] = await Promise.all([
      this.prisma.inAppNotification.findMany({
        where: {
          ...baseWhere,
          ...(unreadOnly ? { isRead: false } : {}),
        },
        orderBy: { createdAt: 'desc' },
        take,
      }),
      this.prisma.inAppNotification.count({
        where: {
          ...baseWhere,
          isRead: false,
        },
      }),
    ]);

    return { notifications, unreadCount };
  }

  /**
   * Marks a single in-app notification as read after verifying project ownership.
   */
  async markInAppNotificationRead(notificationId: string, userId: string) {
    const existing = await this.prisma.inAppNotification.findUnique({
      where: { id: notificationId },
      include: {
        project: {
          select: { id: true, ownerId: true },
        },
      },
    });

    if (!existing) {
      throw new NotFoundException(
        `Notification with ID "${notificationId}" not found.`,
      );
    }

    if (existing.project.ownerId !== userId) {
      throw new ForbiddenException(
        'You do not have permission to access this notification.',
      );
    }

    if (existing.isRead) {
      return existing;
    }

    return this.prisma.inAppNotification.update({
      where: { id: notificationId },
      data: {
        isRead: true,
        readAt: new Date(),
      },
    });
  }

  /**
   * Marks all unread in-app notifications as read for an owned project (or all owned projects).
   */
  async markAllInAppNotificationsRead(userId: string, projectId?: string) {
    const where: Record<string, any> = { isRead: false };

    if (projectId) {
      const project = await this.resolveOwnedProject(userId, projectId);
      if (!project) {
        return { updatedCount: 0 };
      }
      where.projectId = project.id;
    } else {
      where.project = { ownerId: userId };
    }

    const result = await this.prisma.inAppNotification.updateMany({
      where,
      data: {
        isRead: true,
        readAt: new Date(),
      },
    });

    return { updatedCount: result.count };
  }

  /**
   * Delivers an event to a single channel using either its OAuth bot token or webhook URL.
   */
  async sendToChannel(
    channel: NotificationChannel,
    event: NotificationEvent,
    encryptedBotToken?: string | null,
  ): Promise<NotificationDeliveryResult> {
    const now = new Date();
    const provider = this.providers.get(channel.type);

    if (!provider) {
      const errorMsg = `No notification provider registered for channel type ${channel.type}.`;
      await this.recordChannelOutcome(channel.id, now, errorMsg);
      return {
        channelId: channel.id,
        type: channel.type,
        success: false,
        deliveredAt: now.toISOString(),
        error: errorMsg,
      };
    }

    try {
      const secret = this.getEncryptionSecret();
      const target: NotificationDeliveryTarget = {};

      if (channel.slackChannelId && encryptedBotToken) {
        target.botToken = decryptWebhookUrl(encryptedBotToken, secret);
        target.channelId = channel.slackChannelId;
        target.threadTs =
          event.eventType === 'INCIDENT_RESOLVED' && event.slackMessageRefs
            ? event.slackMessageRefs[channel.slackChannelId] || null
            : null;
      } else if (channel.webhookUrl) {
        target.webhookUrl = decryptWebhookUrl(channel.webhookUrl, secret);
      } else {
        throw new Error(
          'Channel has neither an active Slack workspace connection nor a webhook URL.',
        );
      }

      const sendResult = await provider.send(target, event);
      await this.recordChannelOutcome(channel.id, now, null);

      return {
        channelId: channel.id,
        type: channel.type,
        success: true,
        deliveredAt: now.toISOString(),
        ...(sendResult && typeof sendResult === 'object'
          ? {
              externalMessageTs: sendResult.messageTs,
              externalChannelId: sendResult.channelId,
            }
          : {}),
      };
    } catch (err: any) {
      const errorMsg = (err?.message || String(err)).slice(0, 500);
      this.logger.warn(
        `Notification delivery failed for channel ${channel.id} (${channel.type}): ${errorMsg}`,
      );
      await this.recordChannelOutcome(channel.id, null, errorMsg);

      return {
        channelId: channel.id,
        type: channel.type,
        success: false,
        deliveredAt: now.toISOString(),
        error: errorMsg,
      };
    }
  }

  private buildIncidentEvent(
    incident: AlertableIncident,
    eventType: 'INCIDENT_OPENED' | 'INCIDENT_RESOLVED',
    severity: AlertSeverity,
    timestamp: Date,
    slackMessageRefs?: Record<string, string> | null,
  ): NotificationEvent {
    const webAppUrl = (
      process.env.WEB_APP_URL || 'http://localhost:3000'
    ).replace(/\/+$/, '');

    const cleanSummary = (incident.summary || 'Telemetry anomaly detected.')
      .replace(/^#+\s*/gm, '')
      .trim();

    return {
      eventType,
      severity,
      title:
        eventType === 'INCIDENT_RESOLVED'
          ? `[RESOLVED] ${incident.serviceName}`
          : `[${severity}] ${incident.serviceName} Incident`,
      summary: cleanSummary,
      projectId: incident.projectId,
      projectName: incident.project?.name || undefined,
      serviceName: incident.serviceName,
      incidentId: incident.id,
      errorRate: incident.errorRate,
      p99LatencyMs: incident.p99LatencyMs,
      traceId: incident.traceId,
      suspectCommit: incident.suspectCommitSha
        ? {
            sha: incident.suspectCommitSha,
            message: incident.suspectCommitMessage,
            author: incident.suspectCommitAuthor,
            url: incident.suspectCommitUrl,
          }
        : null,
      suspectDeployment: incident.suspectDeployment
        ? {
            provider: incident.suspectDeployment.provider,
            externalDeployId: incident.suspectDeployment.externalDeployId,
            serviceName: incident.suspectDeployment.serviceName,
            environment: incident.suspectDeployment.environment,
            branch: incident.suspectDeployment.branch,
            commitAuthor: incident.suspectDeployment.commitAuthor,
            deployUrl: incident.suspectDeployment.deployUrl,
            lagMinutes: incident.deployLagMinutes ?? null,
          }
        : null,
      incidentUrl: `${webAppUrl}/incidents?id=${encodeURIComponent(incident.id)}`,
      traceUrl: incident.traceId
        ? `${webAppUrl}/traces?id=${encodeURIComponent(incident.traceId)}`
        : undefined,
      timestamp: timestamp.toISOString(),
      slackMessageRefs: slackMessageRefs || null,
    };
  }

  private async recordIncidentOutcome(
    incidentId: string,
    results: NotificationDeliveryResult[],
  ): Promise<void> {
    if (results.length === 0) return;

    const failures = results.filter((r) => !r.success);
    const alertLastError =
      failures.length > 0
        ? failures
            .map((f) => `${f.type}: ${f.error || 'Delivery failed'}`)
            .join('; ')
            .slice(0, 500)
        : null;

    const slackMessageRefs: Record<string, string> = {};
    for (const r of results) {
      if (r.success && r.externalChannelId && r.externalMessageTs) {
        slackMessageRefs[r.externalChannelId] = r.externalMessageTs;
      }
    }

    try {
      await this.prisma.incident.update({
        where: { id: incidentId },
        data: {
          alertLastError,
          ...(Object.keys(slackMessageRefs).length > 0
            ? { slackMessageRefs }
            : {}),
        },
      });
    } catch (err: any) {
      this.logger.warn(
        `Unable to persist alert outcome on incident ${incidentId}: ${err?.message || err}`,
      );
    }
  }

  private async recordChannelOutcome(
    channelId: string,
    triggeredAt: Date | null,
    error: string | null,
  ): Promise<void> {
    try {
      await this.prisma.notificationChannel.update({
        where: { id: channelId },
        data: {
          ...(triggeredAt ? { lastTriggeredAt: triggeredAt } : {}),
          lastError: error,
        },
      });
    } catch (err: any) {
      this.logger.error(
        `Failed to update delivery status for channel ${channelId}: ${err?.message || err}`,
      );
    }
  }
}
