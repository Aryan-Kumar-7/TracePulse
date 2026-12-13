import {
  BadRequestException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  AlertSeverity,
  NotificationChannel,
  NotificationChannelType,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CryptoService } from '../common/crypto.service';
import { ProjectAuthorizationService } from '../common/project-authorization.service';
import { NotificationChannelView } from './notifications.types';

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

/**
 * Manages CRUD operations, project/channel authorization, and secret masking
 * for external notification channels.
 */
@Injectable()
export class NotificationChannelsService {
  private readonly cryptoService: CryptoService;
  private readonly projectAuth: ProjectAuthorizationService;

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    @Optional() cryptoService?: CryptoService,
    @Optional() projectAuth?: ProjectAuthorizationService,
  ) {
    this.cryptoService = cryptoService ?? new CryptoService(this.configService);
    this.projectAuth = projectAuth ?? new ProjectAuthorizationService(this.prisma);
  }

  /**
   * Verifies that `projectId` exists and is owned by `userId`.
   * When `projectId` is omitted, falls back to the user's earliest owned project.
   */
  async resolveOwnedProject(userId: string, projectId?: string) {
    return this.projectAuth.resolveOwnedProject(userId, projectId, {
      forbiddenMessage:
        'You do not have permission to manage notifications for this project.',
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

    this.projectAuth.assertOwner(
      channel.project.ownerId,
      userId,
      'You do not have permission to manage this notification channel.',
    );

    return channel;
  }

  /**
   * Converts a database channel entity into a safe, secret-masked view.
   */
  serializeChannel(channel: NotificationChannel): NotificationChannelView {
    let masked: string | null = null;
    if (channel.webhookUrl) {
      try {
        const plainUrl = this.cryptoService.decrypt(channel.webhookUrl);
        masked = this.cryptoService.maskUrl(plainUrl);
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
      ? this.cryptoService.encrypt(input.webhookUrl)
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

  async updateChannel(
    channelId: string,
    userId: string,
    input: UpdateChannelInput,
    expectedType?: NotificationChannelType,
  ): Promise<NotificationChannelView> {
    const channel = await this.resolveOwnedChannel(
      channelId,
      userId,
      expectedType,
    );

    if (
      input.slackChannelId !== undefined &&
      !channel.project.slackInstallation
    ) {
      throw new BadRequestException(
        'Slack workspace must be connected via OAuth before assigning workspace channels.',
      );
    }

    const data: Record<string, any> = {};
    if (input.name !== undefined) data.name = input.name.trim();
    if (input.webhookUrl !== undefined) {
      data.webhookUrl = this.cryptoService.encrypt(input.webhookUrl);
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
}
