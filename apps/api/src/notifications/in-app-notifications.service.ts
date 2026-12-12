import {
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { AlertSeverity } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectAuthorizationService } from '../common/project-authorization.service';
import { NotificationEvent } from './notifications.types';

/**
 * Manages persisted in-app notifications and read-state transitions
 * scoped to the authenticated user's owned projects.
 */
@Injectable()
export class InAppNotificationsService {
  private readonly logger = new Logger(InAppNotificationsService.name);
  private readonly projectAuth: ProjectAuthorizationService;

  constructor(
    private readonly prisma: PrismaService,
    @Optional() projectAuth?: ProjectAuthorizationService,
  ) {
    this.projectAuth = projectAuth ?? new ProjectAuthorizationService(this.prisma);
  }

  async createFromEvent(event: NotificationEvent): Promise<string | null> {
    if (event.eventType === 'TEST') {
      return null;
    }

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
      return created.id;
    } catch (err: any) {
      this.logger.error(
        `Failed to persist in-app notification for project ${event.projectId}: ${err?.message || err}`,
      );
      return null;
    }
  }

  async listInAppNotifications(
    userId: string,
    projectId?: string,
    unreadOnly = false,
    limit = 30,
  ) {
    const baseWhere: Record<string, any> = {};

    if (projectId) {
      const project = await this.projectAuth.resolveOwnedProject(
        userId,
        projectId,
        {
          forbiddenMessage:
            'You do not have permission to manage notifications for this project.',
        },
      );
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

    this.projectAuth.assertOwner(
      existing.project.ownerId,
      userId,
      'You do not have permission to access this notification.',
    );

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

  async markAllInAppNotificationsRead(userId: string, projectId?: string) {
    const where: Record<string, any> = { isRead: false };

    if (projectId) {
      const project = await this.projectAuth.resolveOwnedProject(
        userId,
        projectId,
        {
          forbiddenMessage:
            'You do not have permission to manage notifications for this project.',
        },
      );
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
}
