import {
  BadGatewayException,
  Injectable,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DeployConnection, DeployProvider, DeployStatus } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CryptoService } from '../../common/crypto.service';
import {
  mapVercelApiDeployment,
  ParsedDeploymentEvent,
  parseVercelWebhookPayload,
  verifyVercelSignature,
} from '../deploy-webhook.util';
import {
  DeployProviderAdapter,
  DeployWebhookHeaders,
} from './deploy-provider.adapter';
import { DeployProviderRegistry } from './deploy-provider.registry';

@Injectable()
export class VercelDeployAdapter implements DeployProviderAdapter, OnModuleInit {
  readonly provider = DeployProvider.VERCEL;
  readonly supportsApiSync = true;
  private readonly cryptoService: CryptoService;

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    @Optional() private readonly registry?: DeployProviderRegistry,
    @Optional() cryptoService?: CryptoService,
  ) {
    this.cryptoService = cryptoService ?? new CryptoService(this.configService);
  }

  onModuleInit() {
    this.registry?.register(this);
  }

  buildWebhookUrl(apiBaseUrl: string, webhookPublicId: string): string {
    return `${apiBaseUrl}/v1/webhooks/deployments/vercel/${webhookPublicId}`;
  }

  buildSimulatedDeployment(
    conn: DeployConnection,
    shortRand: string,
    fakeSha: string,
    now: Date,
  ): ParsedDeploymentEvent {
    const serviceName =
      conn.displayName.toLowerCase().replace(/[^a-z0-9-]+/g, '-') ||
      'web-frontend';

    return {
      externalDeployId: `dpl_sim_${shortRand}`,
      serviceName,
      environment: 'production',
      status: DeployStatus.READY,
      commitSha: fakeSha,
      commitMessage: `chore: simulated vercel production release (${shortRand})`,
      commitAuthor: 'tracepulse-simulator',
      branch: 'main',
      deployUrl: `https://${serviceName}-${shortRand}.vercel.app`,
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
    return verifyVercelSignature(rawBody, headers.vercelSignature, secret);
  }

  parseWebhookPayload(
    parsedBody: any,
    displayName: string,
  ): ParsedDeploymentEvent {
    return parseVercelWebhookPayload(parsedBody, displayName);
  }

  canBackgroundSync(): boolean {
    return true;
  }

  async prepareSyncToken(
    conn: DeployConnection,
    currentAccessToken: string,
  ): Promise<string> {
    const clientId =
      this.configService?.get<string>('VERCEL_CLIENT_ID')?.trim() ||
      process.env.VERCEL_CLIENT_ID?.trim();
    const clientSecret =
      this.configService?.get<string>('VERCEL_CLIENT_SECRET')?.trim() ||
      process.env.VERCEL_CLIENT_SECRET?.trim();
    if (!clientId || !clientSecret || !this.prisma.project?.findUnique) {
      return currentAccessToken;
    }

    const project = await this.prisma.project
      .findUnique({
        where: { id: conn.projectId },
        include: { vercelInstallation: true },
      })
      .catch(() => null);

    const inst = (project as any)?.vercelInstallation;
    if (!inst?.refreshTokenEncrypted || !inst?.tokenExpiresAt) {
      return currentAccessToken;
    }

    const expiresAtMs = new Date(inst.tokenExpiresAt).getTime();
    if (expiresAtMs - Date.now() > 120_000) {
      return currentAccessToken;
    }

    try {
      const refreshToken = this.cryptoService.decrypt(inst.refreshTokenEncrypted);
      const res = await fetch('https://api.vercel.com/login/oauth/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'refresh_token',
          client_id: clientId,
          client_secret: clientSecret,
          refresh_token: refreshToken,
        }).toString(),
        signal: AbortSignal.timeout(10_000),
      });

      if (!res.ok) {
        return currentAccessToken;
      }

      const data = (await res.json()) as any;
      if (!data?.access_token) {
        return currentAccessToken;
      }

      const newAccess = String(data.access_token);
      const newAccessEnc = this.cryptoService.encrypt(newAccess);
      const newRefreshEnc =
        typeof data.refresh_token === 'string' && data.refresh_token
          ? this.cryptoService.encrypt(data.refresh_token)
          : inst.refreshTokenEncrypted;
      const newExpiresAt =
        typeof data.expires_in === 'number' && Number.isFinite(data.expires_in)
          ? new Date(Date.now() + data.expires_in * 1000)
          : inst.tokenExpiresAt;

      await this.prisma.vercelInstallation.update({
        where: { id: inst.id },
        data: {
          accessTokenEncrypted: newAccessEnc,
          refreshTokenEncrypted: newRefreshEnc,
          tokenExpiresAt: newExpiresAt,
        },
      });

      await this.prisma.deployConnection.update({
        where: { id: conn.id },
        data: { apiTokenEncrypted: newAccessEnc },
      });

      return newAccess;
    } catch {
      return currentAccessToken;
    }
  }

  async fetchDeployments(
    conn: DeployConnection,
    apiToken: string,
  ): Promise<ParsedDeploymentEvent[]> {
    const params = new URLSearchParams({ limit: '20' });
    if (conn.externalServiceId?.trim()) {
      params.set('projectId', conn.externalServiceId.trim());
    }

    let res: Response;
    try {
      res = await fetch(
        `https://api.vercel.com/v6/deployments?${params.toString()}`,
        {
          headers: {
            Authorization: `Bearer ${apiToken}`,
            Accept: 'application/json',
          },
          signal: AbortSignal.timeout(10_000),
        },
      );
    } catch {
      throw new BadGatewayException(
        'Timed out or failed to reach Vercel deployments API.',
      );
    }

    if (!res.ok) {
      const bodyText = await res.text().catch(() => '');
      throw new BadGatewayException(
        `Vercel API returned HTTP ${res.status}${bodyText ? `: ${bodyText.slice(0, 180)}` : ''}`,
      );
    }

    const data = (await res.json()) as { deployments?: any[] };
    const items = Array.isArray(data?.deployments) ? data.deployments : [];
    return items.map((item) => mapVercelApiDeployment(item, conn.displayName));
  }
}
