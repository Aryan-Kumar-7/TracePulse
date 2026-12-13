import {
  BadGatewayException,
  BadRequestException,
  Injectable,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { DeployConnection, DeployProvider, DeployStatus } from '@prisma/client';
import {
  mapRenderApiDeploy,
  ParsedDeploymentEvent,
  parseRenderWebhookPayload,
  verifyRenderSignature,
} from '../deploy-webhook.util';
import {
  DeployProviderAdapter,
  DeployWebhookHeaders,
} from './deploy-provider.adapter';
import { DeployProviderRegistry } from './deploy-provider.registry';

@Injectable()
export class RenderDeployAdapter implements DeployProviderAdapter, OnModuleInit {
  readonly provider = DeployProvider.RENDER;
  readonly supportsApiSync = true;

  constructor(@Optional() private readonly registry?: DeployProviderRegistry) {}

  onModuleInit() {
    this.registry?.register(this);
  }

  buildWebhookUrl(apiBaseUrl: string, webhookPublicId: string): string {
    return `${apiBaseUrl}/v1/webhooks/deployments/render/${webhookPublicId}`;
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
      externalDeployId: `dep-sim-${shortRand}`,
      serviceName,
      environment: 'production',
      status: DeployStatus.READY,
      commitSha: fakeSha,
      commitMessage: `chore: simulated render production release (${shortRand})`,
      commitAuthor: 'tracepulse-simulator',
      branch: 'main',
      deployUrl: `https://${serviceName}.onrender.com`,
      deployedAt: now,
      metadata: {
        simulated: true,
        connectionId: conn.id,
      },
    };
  }

  verifyWebhookSignature(
    rawBody: Buffer | string,
    headers: DeployWebhookHeaders,
    secret: string,
  ): boolean {
    return verifyRenderSignature(rawBody, headers.renderHeaders ?? {}, secret);
  }

  parseWebhookPayload(
    parsedBody: any,
    displayName: string,
  ): ParsedDeploymentEvent {
    return parseRenderWebhookPayload(parsedBody, displayName);
  }

  canBackgroundSync(conn: DeployConnection): boolean {
    return Boolean(conn.externalServiceId?.trim());
  }

  async fetchDeployments(
    conn: DeployConnection,
    apiToken: string,
  ): Promise<ParsedDeploymentEvent[]> {
    if (!conn.externalServiceId) {
      throw new BadRequestException(
        'Render Service ID (e.g. srv-...) is required to sync deployments from Render.',
      );
    }

    const serviceId = encodeURIComponent(conn.externalServiceId.trim());
    const headers = {
      Authorization: `Bearer ${apiToken}`,
      Accept: 'application/json',
    };

    let serviceName = conn.displayName;
    let serviceUrl: string | null = null;

    try {
      const svcRes = await fetch(
        `https://api.render.com/v1/services/${serviceId}`,
        { headers, signal: AbortSignal.timeout(10_000) },
      );
      if (svcRes.ok) {
        const svcJson = (await svcRes.json()) as any;
        serviceName = svcJson?.service?.name || svcJson?.name || serviceName;
        serviceUrl =
          svcJson?.service?.serviceDetails?.url ||
          svcJson?.serviceDetails?.url ||
          null;
      }
    } catch {
      // Best-effort service metadata lookup
    }

    let deploysRes: Response;
    try {
      deploysRes = await fetch(
        `https://api.render.com/v1/services/${serviceId}/deploys?limit=20`,
        { headers, signal: AbortSignal.timeout(10_000) },
      );
    } catch {
      throw new BadGatewayException(
        'Timed out or failed to reach Render deployments API.',
      );
    }

    if (!deploysRes.ok) {
      const bodyText = await deploysRes.text().catch(() => '');
      throw new BadGatewayException(
        `Render API returned HTTP ${deploysRes.status}${bodyText ? `: ${bodyText.slice(0, 180)}` : ''}`,
      );
    }

    const deploysJson = (await deploysRes.json()) as any[];
    if (!Array.isArray(deploysJson)) {
      return [];
    }

    return deploysJson.map((item) =>
      mapRenderApiDeploy(item, serviceName, serviceUrl),
    );
  }
}
