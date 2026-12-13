import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { NotificationsController } from './notifications.controller';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { ROLES_KEY } from '../auth/roles.decorator';

describe('NotificationsController', () => {
  let controller: NotificationsController;
  let mockEngine: any;
  const user1 = { id: 'user-1', email: 'alice@example.com' };

  beforeEach(() => {
    mockEngine = {
      listInAppNotifications: vi.fn().mockResolvedValue({
        notifications: [{ id: 'notif-1', title: 'Incident' }],
        unreadCount: 1,
      }),
      markInAppNotificationRead: vi
        .fn()
        .mockResolvedValue({ id: 'notif-1', isRead: true }),
      markAllInAppNotificationsRead: vi
        .fn()
        .mockResolvedValue({ updatedCount: 3 }),
    };

    controller = new NotificationsController(mockEngine);
  });

  it('is protected by JwtAuthGuard and RolesGuard with ADMIN/MEMBER roles on mutations', () => {
    const guards = Reflect.getMetadata(
      GUARDS_METADATA,
      NotificationsController,
    );
    expect(guards).toContain(JwtAuthGuard);
    expect(guards).toContain(RolesGuard);
    expect(
      Reflect.getMetadata(ROLES_KEY, NotificationsController.prototype.markAsRead),
    ).toEqual(['ADMIN', 'MEMBER']);
    expect(
      Reflect.getMetadata(ROLES_KEY, NotificationsController.prototype.markAllAsRead),
    ).toEqual(['ADMIN', 'MEMBER']);
  });

  it('delegates scoped listing, read, and read-all to NotificationEngineService', async () => {
    const listRes = await controller.listNotifications(
      user1,
      'proj-1',
      'true',
      '15',
    );
    expect(mockEngine.listInAppNotifications).toHaveBeenCalledWith(
      'user-1',
      'proj-1',
      true,
      15,
    );
    expect(listRes.unreadCount).toBe(1);

    await controller.markAsRead(user1, 'notif-1');
    expect(mockEngine.markInAppNotificationRead).toHaveBeenCalledWith(
      'notif-1',
      'user-1',
    );

    const readAllRes = await controller.markAllAsRead(user1, 'proj-1');
    expect(mockEngine.markAllInAppNotificationsRead).toHaveBeenCalledWith(
      'user-1',
      'proj-1',
    );
    expect(readAllRes.updatedCount).toBe(3);
  });

  it('propagates ForbiddenException for cross-tenant notification access', async () => {
    mockEngine.markInAppNotificationRead.mockRejectedValueOnce(
      new ForbiddenException('Forbidden'),
    );

    await expect(controller.markAsRead(user1, 'notif-other')).rejects.toThrow(
      ForbiddenException,
    );
  });
});
