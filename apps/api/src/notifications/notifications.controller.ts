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
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { CurrentUser } from '../auth/current-user.decorator';
import { InAppNotificationsService } from './in-app-notifications.service';
import { MarkAllReadDto } from './dto/mark-all-read.dto';

@Controller(['notifications', 'v1/notifications'])
@UseGuards(JwtAuthGuard, RolesGuard)
export class NotificationsController {
  constructor(
    private readonly inAppNotifications: InAppNotificationsService,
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
    return this.inAppNotifications.listInAppNotifications(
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
  @Roles('ADMIN', 'MEMBER')
  async markAsRead(@CurrentUser() user: any, @Param('id') id: string) {
    return this.inAppNotifications.markInAppNotificationRead(id, user.id);
  }

  /**
   * Marks all unread in-app notifications as read for an owned project (or all owned projects).
   */
  @Post('read-all')
  @Roles('ADMIN', 'MEMBER')
  @HttpCode(HttpStatus.OK)
  async markAllAsRead(
    @CurrentUser() user: any,
    @Query('projectId') queryProjectId?: string,
    @Body() body?: MarkAllReadDto,
  ) {
    return this.inAppNotifications.markAllInAppNotificationsRead(
      user.id,
      queryProjectId || body?.projectId,
    );
  }
}
