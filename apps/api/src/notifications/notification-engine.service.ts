import { Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  AlertSeverity,
  Incident,
  NotificationChannel,
  NotificationChannelType,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CryptoService } from '../common/crypto.service';
import { ProjectAuthorizationService } from '../common/project-authorization.service';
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
  CreateChannelInput,
  NotificationChannelsService,
  UpdateChannelInput,
} from './notification-channels.service';
import { InAppNotificationsService } from './in-app-notifications.service';

export type { CreateChannelInput, UpdateChannelInput };

const SEVERITY_RANK: Record<NotificationSeverity | AlertSeverity, number> = {
  P1: 1,
  P2: 2,
  P3: 3,
};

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

/**
 * Core alert dispatching engine and provider registry.
 * Coordinates incident alert deduplication & external provider delivery while
 * delegating channel CRUD to `NotificationChannelsService` and in-app feed to `InAppNotificationsService`.
 */
@Injectable()
export class NotificationEngineService {
  private readonly logger = new Logger(NotificationEngineService.name);
  private readonly providers = new Map<
    NotificationChannelType,
    NotificationProvider
  >();
  private readonly cryptoService: CryptoService;
  private readonly channelsService: NotificationChannelsService;
  private readonly inAppService: InAppNotificationsService;

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    @Optional() cryptoService?: CryptoService,
    @Optional() projectAuth?: ProjectAuthorizationService,
    @Optional() channelsService?: NotificationChannelsService,
    @Optional() inAppService?: InAppNotificationsService,
  ) {
    this.cryptoService = cryptoService ?? new CryptoService(this.configService);
    const auth = projectAuth ?? new ProjectAuthorizationService(this.prisma);
    this.channelsService =
      channelsService ??
      new NotificationChannelsService(
        this.prisma,
        this.configService,
        this.cryptoService,
        auth,
      );
    this.inAppService =
      inAppService ?? new InAppNotificationsService(this.prisma, auth);
  }

  /**
   * Registers an integration provider (e.g., Slack, Discord) with the core engine.
   */
  registerProvider(provider: NotificationProvider): void {
    this.providers.set(provider.type, provider);
    this.logger.log(`Registered notification provider: ${provider.type}`);
  }

  getEncryptionSecret(): string {
    return this.cryptoService.getEncryptionSecret();
  }

  async resolveOwnedProject(userId: string, projectId?: string) {
    return this.channelsService.resolveOwnedProject(userId, projectId);
  }

  async resolveOwnedChannel(
    channelId: string,
    userId: string,
    expectedType?: NotificationChannelType,
  ) {
    return this.channelsService.resolveOwnedChannel(
      channelId,
      userId,
      expectedType,
    );
  }

  serializeChannel(channel: NotificationChannel): NotificationChannelView {
    return this.channelsService.serializeChannel(channel);
  }

  async listChannels(
    userId: string,
    projectId?: string,
    type?: NotificationChannelType,
  ): Promise<NotificationChannelView[]> {
    return this.channelsService.listChannels(userId, projectId, type);
  }

  async createChannel(
    userId: string,
    input: CreateChannelInput,
  ): Promise<NotificationChannelView> {
    return this.channelsService.createChannel(userId, input);
  }

  async updateChannel(
    channelId: string,
    userId: string,
    input: UpdateChannelInput,
    expectedType?: NotificationChannelType,
  ): Promise<NotificationChannelView> {
    return this.channelsService.updateChannel(
      channelId,
      userId,
      input,
      expectedType,
    );
  }

  async deleteChannel(
    channelId: string,
    userId: string,
    expectedType?: NotificationChannelType,
  ): Promise<{ deleted: true; id: string }> {
    return this.channelsService.deleteChannel(channelId, userId, expectedType);
  }

  /**
   * Sends an immediate test notification through a single owned channel.
   */
  async testChannel(
    channelId: string,
    userId: string,
    expectedType?: NotificationChannelType,
  ): Promise<TestNotificationChannelResponse> {
    const channel = await this.channelsService.resolveOwnedChannel(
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
      channel: this.channelsService.serializeChannel(refreshed || channel),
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
    const inAppNotificationId = await this.inAppService.createFromEvent(event);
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

  async listInAppNotifications(
    userId: string,
    projectId?: string,
    unreadOnly = false,
    limit = 30,
  ) {
    return this.inAppService.listInAppNotifications(
      userId,
      projectId,
      unreadOnly,
      limit,
    );
  }

  async markInAppNotificationRead(notificationId: string, userId: string) {
    return this.inAppService.markInAppNotificationRead(notificationId, userId);
  }

  async markAllInAppNotificationsRead(userId: string, projectId?: string) {
    return this.inAppService.markAllInAppNotificationsRead(userId, projectId);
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
      const target: NotificationDeliveryTarget = {};

      if (channel.slackChannelId && encryptedBotToken) {
        target.botToken = this.cryptoService.decrypt(encryptedBotToken);
        target.channelId = channel.slackChannelId;
        target.threadTs =
          event.eventType === 'INCIDENT_RESOLVED' && event.slackMessageRefs
            ? event.slackMessageRefs[channel.slackChannelId] || null
            : null;
      } else if (channel.webhookUrl) {
        target.webhookUrl = this.cryptoService.decrypt(channel.webhookUrl);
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
