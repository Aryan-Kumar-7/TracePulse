import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { AuthModule } from '../auth/auth.module';
import { RedisModule } from '../redis/redis.module';
import { DeploymentsService } from './deployments.service';
import { DeploymentsController } from './deployments.controller';
import { DeployWebhooksController } from './deploy-webhooks.controller';
import { DeployIntegrationsService } from './deploy-integrations.service';
import { DeployIntegrationsController } from './deploy-integrations.controller';

@Module({
  imports: [PrismaModule, AuthModule, RedisModule],
  controllers: [
    DeploymentsController,
    DeployWebhooksController,
    DeployIntegrationsController,
  ],
  providers: [DeploymentsService, DeployIntegrationsService],
  exports: [DeploymentsService, DeployIntegrationsService],
})
export class DeploymentsModule {}
