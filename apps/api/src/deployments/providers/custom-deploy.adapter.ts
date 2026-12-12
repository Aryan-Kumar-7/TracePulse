import { Injectable, OnModuleInit, Optional } from '@nestjs/common';
import { DeployConnection, DeployProvider, DeployStatus } from '@prisma/client';
import { ParsedDeploymentEvent } from '../deploy-webhook.util';
import { DeployProviderAdapter } from './deploy-provider.adapter';
import { DeployProviderRegistry } from './deploy-provider.registry';

@Injectable()
export class CustomDeployAdapter implements DeployProviderAdapter, OnModuleInit {
  readonly provider = DeployProvider.CUSTOM;
  readonly supportsApiSync = false;

  constructor(@Optional() private readonly registry?: DeployProviderRegistry) {}

  onModuleInit() {
    this.registry?.register(this);
  }

  buildWebhookUrl(apiBaseUrl: string): string {
    return `${apiBaseUrl}/v1/deployments/ingest`;
  }

  buildSimulatedDeployment(
    conn: DeployConnection,
    shortRand: string,
    fakeSha: string,
    now: Date,
  ): ParsedDeploymentEvent {
    const serviceName =
      conn.displayName.toLowerCase().replace(/[^a-z0-9-]+/g, '-') ||
      'api-backend';

    return {
      externalDeployId: `sim-${shortRand}`,
      serviceName,
      environment: 'production',
      status: DeployStatus.READY,
      commitSha: fakeSha,
      commitMessage: `chore: simulated custom production release (${shortRand})`,
      commitAuthor: 'tracepulse-simulator',
      branch: 'main',
      deployUrl: `https://${serviceName}.example.com`,
      deployedAt: now,
      metadata: {
        simulated: true,
        connectionId: conn.id,
      },
    };
  }
}
