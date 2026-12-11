import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PrismaModule } from '../prisma/prisma.module';
import { RedisModule } from '../redis/redis.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { SlackService } from './slack.service';
import { SlackOAuthService } from './slack-oauth.service';
import { SlackIntegrationsController } from './slack-integrations.controller';

@Module({
  imports: [PrismaModule, RedisModule, AuthModule, NotificationsModule],
  controllers: [SlackIntegrationsController],
  providers: [SlackService, SlackOAuthService],
  exports: [SlackService, SlackOAuthService],
})
export class SlackModule {}
