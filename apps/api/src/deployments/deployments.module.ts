import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { AuthModule } from '../auth/auth.module';
import { RedisModule } from '../redis/redis.module';
import { DeployProviderRegistry } from './providers/deploy-provider.registry';
import { VercelDeployAdapter } from './providers/vercel-deploy.adapter';
import { RenderDeployAdapter } from './providers/render-deploy.adapter';
import { CustomDeployAdapter } from './providers/custom-deploy.adapter';
import { DeployConnectionsService } from './deploy-connections.service';
import { DeployIngestionService } from './deploy-ingestion.service';
import { DeploySyncService } from './deploy-sync.service';
import { DeploymentsService } from './deployments.service';
import { DeploymentsController } from './deployments.controller';
import { DeployWebhooksController } from './deploy-webhooks.controller';
import { VercelIntegrationService } from './vercel-integration.service';
import { RenderIntegrationService } from './render-integration.service';
import { DeployIntegrationsService } from './deploy-integrations.service';
import { DeployIntegrationsController } from './deploy-integrations.controller';

@Module({
  imports: [PrismaModule, AuthModule, RedisModule],
  controllers: [
    DeploymentsController,
    DeployWebhooksController,
    DeployIntegrationsController,
  ],
  providers: [
    DeployProviderRegistry,
    RenderDeployAdapter,
    VercelDeployAdapter,
    CustomDeployAdapter,
    DeployConnectionsService,
    DeployIngestionService,
    DeploySyncService,
    DeploymentsService,
    VercelIntegrationService,
    RenderIntegrationService,
    DeployIntegrationsService,
  ],
  exports: [
    DeployProviderRegistry,
    DeployConnectionsService,
    DeployIngestionService,
    DeploySyncService,
    DeploymentsService,
    VercelIntegrationService,
    RenderIntegrationService,
    DeployIntegrationsService,
  ],
})
export class DeploymentsModule {}
