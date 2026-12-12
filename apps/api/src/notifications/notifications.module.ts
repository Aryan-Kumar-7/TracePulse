import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { AuthModule } from '../auth/auth.module';
import { NotificationChannelsService } from './notification-channels.service';
import { InAppNotificationsService } from './in-app-notifications.service';
import { NotificationEngineService } from './notification-engine.service';
import { NotificationsController } from './notifications.controller';

@Module({
  imports: [PrismaModule, AuthModule],
  controllers: [NotificationsController],
  providers: [
    NotificationChannelsService,
    InAppNotificationsService,
    NotificationEngineService,
  ],
  exports: [
    NotificationChannelsService,
    InAppNotificationsService,
    NotificationEngineService,
  ],
})
export class NotificationsModule {}
