import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { NotificationEngineService } from './notification-engine.service';

@Controller(['notifications', 'v1/notifications'])
@UseGuards(JwtAuthGuard)
export class NotificationsController {
  constructor(
    private readonly notificationEngine: NotificationEngineService,
  ) {}

  /**
   * Lists in-app notifications and unread count scoped to the user's owned projects.
   */
  @Get()
  async listNotifications(
    @CurrentUser() user: any,
    @Query('projectId') projectId?: string,
    @Query('unreadOnly') unreadOnly?: string,
    @Query('limit') limit?: string,
  ) {
    const parsedLimit = limit ? parseInt(limit, 10) : 30;
    return this.notificationEngine.listInAppNotifications(
      user.id,
      projectId,
      unreadOnly === 'true',
      Number.isNaN(parsedLimit) ? 30 : parsedLimit,
    );
  }

  /**
   * Marks a single in-app notification as read.
   */
  @Patch(':id/read')
  async markAsRead(@CurrentUser() user: any, @Param('id') id: string) {
    return this.notificationEngine.markInAppNotificationRead(id, user.id);
  }

  /**
   * Marks all unread in-app notifications as read for an owned project (or all owned projects).
   */
  @Post('read-all')
  @HttpCode(HttpStatus.OK)
  async markAllAsRead(
    @CurrentUser() user: any,
    @Query('projectId') queryProjectId?: string,
    @Body() body?: { projectId?: string },
  ) {
    return this.notificationEngine.markAllInAppNotificationsRead(
      user.id,
      queryProjectId || body?.projectId,
    );
  }
}
