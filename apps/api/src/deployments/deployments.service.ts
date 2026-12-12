import {
  BadGatewayException,
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  DeployConnection,
  Deployment,
  DeployProvider,
  DeployStatus,
  Prisma,
} from '@prisma/client';
import {
  CreateDeployConnectionResponse,
  DeployConnectionView,
  DeploymentItem,
  RevealDeploySecretResponse,
  RotateDeploySecretResponse,
  SyncDeploymentsResponse,
  TestDeployConnectionResponse,
} from '@tracepulse/shared';
import * as crypto from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { DEV_DEFAULT_JWT_SECRET } from '../config/auth.config';
import {
  decryptWebhookUrl,
  encryptWebhookUrl,
} from '../notifications/webhook-crypto.util';
import { hashApiKey } from '../auth/api-key.util';
import {
  CreateDeployConnectionDto,
  IngestDeploymentDto,
  UpdateDeployConnectionDto,
} from './dto/deployments.dto';
import {
  generateWebhookPublicId,
  generateWebhookSecret,
  mapRenderApiDeploy,
  mapVercelApiDeployment,
  maskSecretValue,
  ParsedDeploymentEvent,
  parseRenderWebhookPayload,
  parseVercelWebhookPayload,
  RenderSignatureHeaders,
  verifyRenderSignature,
  verifyVercelSignature,
} from './deploy-webhook.util';

@Injectable()
export class DeploymentsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DeploymentsService.name);
  private warmupTimer: NodeJS.Timeout | null = null;
  private syncInterval: NodeJS.Timeout | null = null;
  private isSyncRunning = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
  ) {}

  onModuleInit() {
    if (
      process.env.NODE_ENV === 'test' ||
      process.env.VITEST ||
      process.env.DISABLE_DEPLOY_SYNC_SCHEDULER === 'true'
    ) {
      return;
    }

    this.logger.log(
      'Starting Cloud Deployment background sync scheduler (polling every 60s for token-enabled Render & Vercel connections)...',
    );

    this.warmupTimer = setTimeout(() => {
      this.syncAllEnabledConnections().catch((err) =>
        this.logger.error(
          `Initial deployment background sync failed: ${err?.message || err}`,
        ),
      );
    }, 10_000);

    this.syncInterval = setInterval(() => {
      this.syncAllEnabledConnections().catch((err) =>
        this.logger.error(
          `Scheduled deployment background sync failed: ${err?.message || err}`,
        ),
      );
    }, 60_000);
  }

  onModuleDestroy() {
    if (this.warmupTimer) {
      clearTimeout(this.warmupTimer);
      this.warmupTimer = null;
    }
    if (this.syncInterval) {
      clearInterval(this.syncInterval);
      this.syncInterval = null;
    }
  }

  getEncryptionSecret(): string {
    return (
      process.env.NOTIFICATION_ENCRYPTION_KEY?.trim() ||
      this.configService?.get<string>('NOTIFICATION_ENCRYPTION_KEY')?.trim() ||
      this.configService?.get<string>('auth.jwtSecret')?.trim() ||
      process.env.JWT_SECRET?.trim() ||
      DEV_DEFAULT_JWT_SECRET
    );
  }

  private getApiBaseUrl(): string {
    return (
      process.env.API_PUBLIC_URL?.trim() ||
      process.env.NEXT_PUBLIC_API_URL?.trim() ||
      'http://localhost:4000'
    ).replace(/\/+$/, '');
  }

  buildWebhookUrl(provider: DeployProvider, webhookPublicId: string): string {
    const base = this.getApiBaseUrl();
    if (provider === DeployProvider.VERCEL) {
      return `${base}/v1/webhooks/deployments/vercel/${webhookPublicId}`;
    }
    if (provider === DeployProvider.RENDER) {
      return `${base}/v1/webhooks/deployments/render/${webhookPublicId}`;
    }
    return `${base}/v1/deployments/ingest`;
  }

  serializeConnection(conn: DeployConnection): DeployConnectionView {
    let apiTokenMasked: string | null = null;
    if (conn.apiTokenEncrypted) {
      try {
        const plainToken = decryptWebhookUrl(
          conn.apiTokenEncrypted,
          this.getEncryptionSecret(),
        );
        apiTokenMasked = maskSecretValue(plainToken);
      } catch {
        apiTokenMasked = '•••• (unreadable)';
      }
    }

    return {
      id: conn.id,
      projectId: conn.projectId,
      provider: conn.provider,
      displayName: conn.displayName,
      webhookPublicId: conn.webhookPublicId,
      webhookUrl: this.buildWebhookUrl(conn.provider, conn.webhookPublicId),
      hasApiToken: Boolean(conn.apiTokenEncrypted),
      apiTokenMasked,
      externalServiceId: conn.externalServiceId ?? null,
      isEnabled: conn.isEnabled,
      lastWebhookAt: conn.lastWebhookAt ? conn.lastWebhookAt.toISOString() : null,
      lastSyncedAt: conn.lastSyncedAt ? conn.lastSyncedAt.toISOString() : null,
      lastError: conn.lastError ?? null,
      createdAt: conn.createdAt.toISOString(),
      updatedAt: conn.updatedAt.toISOString(),
    };
  }

  serializeDeployment(dep: Deployment): DeploymentItem {
    return {
      id: dep.id,
      projectId: dep.projectId,
      connectionId: dep.connectionId ?? null,
      provider: dep.provider,
      externalDeployId: dep.externalDeployId,
      serviceName: dep.serviceName,
      environment: dep.environment,
      status: dep.status,
      commitSha: dep.commitSha ?? null,
      commitMessage: dep.commitMessage ?? null,
      commitAuthor: dep.commitAuthor ?? null,
      branch: dep.branch ?? null,
      deployUrl: dep.deployUrl ?? null,
      metadata:
        dep.metadata && typeof dep.metadata === 'object' && !Array.isArray(dep.metadata)
          ? (dep.metadata as Record<string, unknown>)
          : null,
      deployedAt: dep.deployedAt.toISOString(),
      createdAt: dep.createdAt.toISOString(),
    };
  }

  async resolveOwnedProject(userId: string, projectId?: string) {
    if (projectId) {
      const project = await this.prisma.project.findUnique({
        where: { id: projectId },
        select: { id: true, name: true, slug: true, ownerId: true },
      });

      if (!project) {
        throw new NotFoundException(`Project with ID "${projectId}" not found.`);
      }

      if (project.ownerId !== userId) {
        throw new ForbiddenException(
          'You do not have permission to manage deployments for this project.',
        );
      }

      return project;
    }

    return this.prisma.project.findFirst({
      where: { ownerId: userId },
      orderBy: { createdAt: 'asc' },
      select: { id: true, name: true, slug: true, ownerId: true },
    });
  }

  async resolveOwnedConnection(connectionId: string, userId: string) {
    const connection = await this.prisma.deployConnection.findUnique({
      where: { id: connectionId },
      include: {
        project: {
          select: { id: true, name: true, slug: true, ownerId: true },
        },
      },
    });

    if (!connection) {
      throw new NotFoundException(
        `Deployment connection with ID "${connectionId}" not found.`,
      );
    }

    if (connection.project.ownerId !== userId) {
      throw new ForbiddenException(
        'You do not have permission to access this deployment connection.',
      );
    }

    return connection;
  }

  async listDeployments(
    userId: string,
    options?: {
      projectId?: string;
      environment?: string;
      provider?: DeployProvider;
      limit?: number;
    },
  ): Promise<DeploymentItem[]> {
    const project = await this.resolveOwnedProject(userId, options?.projectId);
    if (!project) {
      return [];
    }

    const where: Prisma.DeploymentWhereInput = {
      projectId: project.id,
    };

    if (options?.environment && options.environment !== 'all') {
      where.environment = options.environment.toLowerCase();
    }

    if (
      options?.provider &&
      Object.values(DeployProvider).includes(options.provider)
    ) {
      where.provider = options.provider;
    }

    const take = Math.min(Math.max(options?.limit || 30, 1), 100);

    const rows = await this.prisma.deployment.findMany({
      where,
      orderBy: { deployedAt: 'desc' },
      take,
    });

    return rows.map((row) => this.serializeDeployment(row));
  }

  async listConnections(
    userId: string,
    projectId?: string,
  ): Promise<DeployConnectionView[]> {
    const project = await this.resolveOwnedProject(userId, projectId);
    if (!project) {
      return [];
    }

    const connections = await this.prisma.deployConnection.findMany({
      where: { projectId: project.id },
      orderBy: { createdAt: 'desc' },
    });

    return connections.map((c) => this.serializeConnection(c));
  }

  async createConnection(
    userId: string,
    dto: CreateDeployConnectionDto,
  ): Promise<CreateDeployConnectionResponse> {
    const project = await this.resolveOwnedProject(userId, dto.projectId);
    if (!project) {
      throw new NotFoundException(`Project with ID "${dto.projectId}" not found.`);
    }

    const secret = this.getEncryptionSecret();
    const webhookPublicId = generateWebhookPublicId();
    const plainWebhookSecret = generateWebhookSecret();
    const webhookSecretEncrypted = encryptWebhookUrl(plainWebhookSecret, secret);

    const trimmedToken = dto.apiToken?.trim();
    const apiTokenEncrypted = trimmedToken
      ? encryptWebhookUrl(trimmedToken, secret)
      : null;

    const created = await this.prisma.deployConnection.create({
      data: {
        projectId: project.id,
        provider: dto.provider,
        displayName: dto.displayName.trim(),
        webhookPublicId,
        webhookSecretEncrypted,
        apiTokenEncrypted,
        externalServiceId: dto.externalServiceId?.trim() || null,
        isEnabled: dto.isEnabled ?? true,
      },
    });

    return {
      connection: this.serializeConnection(created),
      webhookSecret: plainWebhookSecret,
    };
  }

  async updateConnection(
    userId: string,
    connectionId: string,
    dto: UpdateDeployConnectionDto,
  ): Promise<DeployConnectionView> {
    await this.resolveOwnedConnection(connectionId, userId);

    const data: Prisma.DeployConnectionUpdateInput = {};
    if (dto.displayName !== undefined) {
      data.displayName = dto.displayName.trim();
    }
    if (dto.externalServiceId !== undefined) {
      data.externalServiceId = dto.externalServiceId?.trim() || null;
    }
    if (dto.isEnabled !== undefined) {
      data.isEnabled = dto.isEnabled;
    }
    if (dto.apiToken !== undefined) {
      const trimmed = dto.apiToken?.trim();
      data.apiTokenEncrypted = trimmed
        ? encryptWebhookUrl(trimmed, this.getEncryptionSecret())
        : null;
    }

    const updated = await this.prisma.deployConnection.update({
      where: { id: connectionId },
      data,
    });

    return this.serializeConnection(updated);
  }

  async revealConnectionSecret(
    userId: string,
    connectionId: string,
  ): Promise<RevealDeploySecretResponse> {
    const conn = await this.resolveOwnedConnection(connectionId, userId);
    const plainSecret = decryptWebhookUrl(
      conn.webhookSecretEncrypted,
      this.getEncryptionSecret(),
    );

    return {
      connectionId: conn.id,
      webhookSecret: plainSecret,
    };
  }

  async rotateConnectionSecret(
    userId: string,
    connectionId: string,
  ): Promise<RotateDeploySecretResponse> {
    await this.resolveOwnedConnection(connectionId, userId);
    const plainSecret = generateWebhookSecret();
    const webhookSecretEncrypted = encryptWebhookUrl(
      plainSecret,
      this.getEncryptionSecret(),
    );

    const updated = await this.prisma.deployConnection.update({
      where: { id: connectionId },
      data: { webhookSecretEncrypted },
    });

    return {
      connection: this.serializeConnection(updated),
      webhookSecret: plainSecret,
    };
  }

  async deleteConnection(
    userId: string,
    connectionId: string,
  ): Promise<{ deleted: boolean; id: string }> {
    await this.resolveOwnedConnection(connectionId, userId);
    await this.prisma.deployConnection.delete({ where: { id: connectionId } });
    return { deleted: true, id: connectionId };
  }

  async testConnection(
    userId: string,
    connectionId: string,
  ): Promise<TestDeployConnectionResponse> {
    const conn = await this.resolveOwnedConnection(connectionId, userId);
    const now = new Date();
    const shortRand = crypto.randomBytes(4).toString('hex');
    const fakeSha = crypto.randomBytes(20).toString('hex');

    const serviceName =
      conn.displayName.toLowerCase().replace(/[^a-z0-9-]+/g, '-') ||
      (conn.provider === DeployProvider.VERCEL ? 'web-frontend' : 'api-backend');

    const externalDeployId =
      conn.provider === DeployProvider.VERCEL
        ? `dpl_sim_${shortRand}`
        : conn.provider === DeployProvider.RENDER
          ? `dep-sim-${shortRand}`
          : `sim-${shortRand}`;

    const deployUrl =
      conn.provider === DeployProvider.VERCEL
        ? `https://${serviceName}-${shortRand}.vercel.app`
        : conn.provider === DeployProvider.RENDER
          ? `https://${serviceName}.onrender.com`
          : `https://${serviceName}.example.com`;

    const deployment = await this.upsertDeployment(conn.projectId, conn.id, conn.provider, {
      externalDeployId,
      serviceName,
      environment: 'production',
      status: DeployStatus.READY,
      commitSha: fakeSha,
      commitMessage: `chore: simulated ${conn.provider.toLowerCase()} production release (${shortRand})`,
      commitAuthor: 'tracepulse-simulator',
      branch: 'main',
      deployUrl,
      deployedAt: now,
      metadata: {
        simulated: true,
        connectionId: conn.id,
      },
    });

    const updatedConn = await this.prisma.deployConnection.update({
      where: { id: conn.id },
      data: {
        lastWebhookAt: now,
        lastError: null,
      },
    });

    return {
      connection: this.serializeConnection(updatedConn),
      deployment: this.serializeDeployment(deployment),
    };
  }

  async syncConnection(
    userId: string,
    connectionId: string,
  ): Promise<SyncDeploymentsResponse> {
    const conn = await this.resolveOwnedConnection(connectionId, userId);

    if (conn.provider === DeployProvider.CUSTOM) {
      throw new BadRequestException(
        'API sync is only supported for RENDER and VERCEL connections. Use POST /v1/deployments/ingest for CI/CD pipelines.',
      );
    }

    if (!conn.apiTokenEncrypted) {
      throw new BadRequestException(
        `No API token configured for "${conn.displayName}". Add your ${conn.provider} API token first.`,
      );
    }

    const { updatedConn, deployments } = await this.syncSingleConnection(conn);

    return {
      connection: this.serializeConnection(updatedConn),
      syncedCount: deployments.length,
      deployments: deployments.map((d) => this.serializeDeployment(d)),
    };
  }

  /**
   * Background 60-second sync loop for all enabled Render & Vercel connections
   * that have an encrypted per-project API token configured.
   */
  async syncAllEnabledConnections(): Promise<{
    processed: number;
    syncedTotal: number;
    failures: number;
    skipped?: boolean;
  }> {
    if (this.isSyncRunning) {
      return { processed: 0, syncedTotal: 0, failures: 0, skipped: true };
    }

    this.isSyncRunning = true;
    let processed = 0;
    let syncedTotal = 0;
    let failures = 0;

    try {
      const connections = await this.prisma.deployConnection.findMany({
        where: {
          isEnabled: true,
          provider: { in: [DeployProvider.RENDER, DeployProvider.VERCEL] },
          apiTokenEncrypted: { not: null },
        },
        orderBy: { updatedAt: 'asc' },
      });

      for (const conn of connections) {
        if (conn.provider === DeployProvider.RENDER && !conn.externalServiceId?.trim()) {
          continue;
        }

        processed += 1;
        try {
          const { deployments } = await this.syncSingleConnection(conn);
          syncedTotal += deployments.length;
        } catch (err: any) {
          failures += 1;
          this.logger.warn(
            `Background sync failed for connection ${conn.id} (${conn.provider}, project ${conn.projectId}): ${err?.message || err}`,
          );
        }
      }

      if (processed > 0) {
        this.logger.debug(
          `Deployment background sync completed: ${processed} connection(s), ${syncedTotal} deployment(s) upserted, ${failures} failure(s).`,
        );
      }

      return { processed, syncedTotal, failures };
    } finally {
      this.isSyncRunning = false;
    }
  }

  private async syncSingleConnection(conn: DeployConnection): Promise<{
    updatedConn: DeployConnection;
    deployments: Deployment[];
  }> {
    let apiToken = decryptWebhookUrl(
      conn.apiTokenEncrypted!,
      this.getEncryptionSecret(),
    );

    if (conn.provider === DeployProvider.VERCEL) {
      apiToken = await this.ensureFreshVercelToken(conn, apiToken);
    }

    try {
      const parsedEvents: ParsedDeploymentEvent[] =
        conn.provider === DeployProvider.RENDER
          ? await this.fetchRenderDeployments(conn, apiToken)
          : await this.fetchVercelDeployments(conn, apiToken);

      const deployments: Deployment[] = [];
      for (const evt of parsedEvents) {
        const record = await this.upsertDeployment(
          conn.projectId,
          conn.id,
          conn.provider,
          evt,
        );
        deployments.push(record);
      }

      const updatedConn = await this.prisma.deployConnection.update({
        where: { id: conn.id },
        data: {
          lastSyncedAt: new Date(),
          lastError: null,
        },
      });

      return { updatedConn, deployments };
    } catch (err: any) {
      const safeMsg = (err?.message || 'Deployment sync failed').slice(0, 300);
      await this.prisma.deployConnection
        .update({
          where: { id: conn.id },
          data: { lastError: safeMsg },
        })
        .catch(() => {});

      if (
        err instanceof BadRequestException ||
        err instanceof BadGatewayException
      ) {
        throw err;
      }
      throw new BadGatewayException(safeMsg);
    }
  }

  private async ensureFreshVercelToken(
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

    // Refresh if expiring within the next 2 minutes
    const expiresAtMs = new Date(inst.tokenExpiresAt).getTime();
    if (expiresAtMs - Date.now() > 120_000) {
      return currentAccessToken;
    }

    try {
      const encSecret = this.getEncryptionSecret();
      const refreshToken = decryptWebhookUrl(inst.refreshTokenEncrypted, encSecret);
      const res = await fetch('https://api.vercel.com/login/oauth/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'refresh_token',
          client_id: clientId,
          client_secret: clientSecret,
          refresh_token: refreshToken,
        }).toString(),
      });

      if (!res.ok) {
        return currentAccessToken;
      }

      const data = (await res.json()) as any;
      if (!data?.access_token) {
        return currentAccessToken;
      }

      const newAccess = String(data.access_token);
      const newAccessEnc = encryptWebhookUrl(newAccess, encSecret);
      const newRefreshEnc =
        typeof data.refresh_token === 'string' && data.refresh_token
          ? encryptWebhookUrl(data.refresh_token, encSecret)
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

  private async fetchRenderDeployments(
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
        { headers },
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

    const deploysRes = await fetch(
      `https://api.render.com/v1/services/${serviceId}/deploys?limit=20`,
      { headers },
    );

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

  private async fetchVercelDeployments(
    conn: DeployConnection,
    apiToken: string,
  ): Promise<ParsedDeploymentEvent[]> {
    const params = new URLSearchParams({ limit: '20' });
    if (conn.externalServiceId?.trim()) {
      params.set('projectId', conn.externalServiceId.trim());
    }

    const res = await fetch(
      `https://api.vercel.com/v6/deployments?${params.toString()}`,
      {
        headers: {
          Authorization: `Bearer ${apiToken}`,
          Accept: 'application/json',
        },
      },
    );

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

  async ingestGenericDeployment(
    rawApiKey: string | undefined,
    dto: IngestDeploymentDto,
  ): Promise<DeploymentItem> {
    const key = rawApiKey?.trim();
    if (!key) {
      throw new UnauthorizedException(
        'Missing TracePulse API Key. Provide x-tracepulse-key header.',
      );
    }

    const keyHash = hashApiKey(key);
    const apiKey = await this.prisma.apiKey.findUnique({
      where: { keyHash },
      select: { id: true, projectId: true },
    });

    if (!apiKey) {
      throw new UnauthorizedException(
        'Invalid or revoked TracePulse API Key. Check your x-tracepulse-key header.',
      );
    }

    void this.prisma.apiKey
      .update({
        where: { id: apiKey.id },
        data: { lastUsedAt: new Date() },
      })
      .catch(() => {});

    const provider = dto.provider || DeployProvider.CUSTOM;
    const deployedAt = dto.deployedAt ? new Date(dto.deployedAt) : new Date();
    const safeDeployedAt = Number.isNaN(deployedAt.getTime())
      ? new Date()
      : deployedAt;

    const record = await this.upsertDeployment(apiKey.projectId, null, provider, {
      externalDeployId: dto.externalDeployId.trim(),
      serviceName: dto.serviceName.trim(),
      environment: (dto.environment || 'production').trim().toLowerCase(),
      status: dto.status || DeployStatus.READY,
      commitSha: dto.commitSha?.trim() || null,
      commitMessage: dto.commitMessage?.trim() || null,
      commitAuthor: dto.commitAuthor?.trim() || null,
      branch: dto.branch?.trim() || null,
      deployUrl: dto.deployUrl?.trim() || null,
      deployedAt: safeDeployedAt,
      metadata: dto.metadata,
    });

    return this.serializeDeployment(record);
  }

  async handleVercelWebhook(
    webhookPublicId: string,
    rawBody: Buffer | string,
    parsedBody: any,
    signatureHeader: string | undefined,
  ): Promise<{ received: true; deployment: DeploymentItem }> {
    const conn = await this.prisma.deployConnection.findUnique({
      where: { webhookPublicId },
    });

    if (!conn || conn.provider !== DeployProvider.VERCEL) {
      throw new NotFoundException('Vercel deployment webhook endpoint not found.');
    }

    if (!conn.isEnabled) {
      throw new ForbiddenException('Deployment connection is currently disabled.');
    }

    const secret = decryptWebhookUrl(
      conn.webhookSecretEncrypted,
      this.getEncryptionSecret(),
    );

    if (!verifyVercelSignature(rawBody, signatureHeader, secret)) {
      await this.prisma.deployConnection
        .update({
          where: { id: conn.id },
          data: { lastError: 'Rejected webhook due to invalid x-vercel-signature.' },
        })
        .catch(() => {});
      throw new UnauthorizedException('Invalid Vercel webhook signature.');
    }

    const parsed = parseVercelWebhookPayload(parsedBody, conn.displayName);
    const deployment = await this.upsertDeployment(
      conn.projectId,
      conn.id,
      DeployProvider.VERCEL,
      parsed,
    );

    await this.prisma.deployConnection.update({
      where: { id: conn.id },
      data: {
        lastWebhookAt: new Date(),
        lastError: null,
      },
    });

    this.logger.log(
      `Ingested Vercel deployment ${parsed.externalDeployId} (${parsed.status}) for project ${conn.projectId}`,
    );

    return {
      received: true,
      deployment: this.serializeDeployment(deployment),
    };
  }

  async handleRenderWebhook(
    webhookPublicId: string,
    rawBody: Buffer | string,
    parsedBody: any,
    headers: RenderSignatureHeaders,
  ): Promise<{ received: true; deployment: DeploymentItem }> {
    const conn = await this.prisma.deployConnection.findUnique({
      where: { webhookPublicId },
    });

    if (!conn || conn.provider !== DeployProvider.RENDER) {
      throw new NotFoundException('Render deployment webhook endpoint not found.');
    }

    if (!conn.isEnabled) {
      throw new ForbiddenException('Deployment connection is currently disabled.');
    }

    const secret = decryptWebhookUrl(
      conn.webhookSecretEncrypted,
      this.getEncryptionSecret(),
    );

    if (!verifyRenderSignature(rawBody, headers, secret)) {
      await this.prisma.deployConnection
        .update({
          where: { id: conn.id },
          data: { lastError: 'Rejected webhook due to invalid Render webhook signature.' },
        })
        .catch(() => {});
      throw new UnauthorizedException('Invalid Render webhook signature.');
    }

    const parsed = parseRenderWebhookPayload(parsedBody, conn.displayName);
    const deployment = await this.upsertDeployment(
      conn.projectId,
      conn.id,
      DeployProvider.RENDER,
      parsed,
    );

    await this.prisma.deployConnection.update({
      where: { id: conn.id },
      data: {
        lastWebhookAt: new Date(),
        lastError: null,
      },
    });

    this.logger.log(
      `Ingested Render deployment ${parsed.externalDeployId} (${parsed.status}) for project ${conn.projectId}`,
    );

    return {
      received: true,
      deployment: this.serializeDeployment(deployment),
    };
  }

  async upsertDeployment(
    projectId: string,
    connectionId: string | null,
    provider: DeployProvider,
    event: ParsedDeploymentEvent,
  ): Promise<Deployment> {
    const metadataValue = event.metadata
      ? (event.metadata as Prisma.InputJsonValue)
      : undefined;

    return this.prisma.deployment.upsert({
      where: {
        projectId_provider_externalDeployId: {
          projectId,
          provider,
          externalDeployId: event.externalDeployId,
        },
      },
      create: {
        projectId,
        connectionId,
        provider,
        externalDeployId: event.externalDeployId,
        serviceName: event.serviceName,
        environment: event.environment,
        status: event.status,
        commitSha: event.commitSha ?? null,
        commitMessage: event.commitMessage ?? null,
        commitAuthor: event.commitAuthor ?? null,
        branch: event.branch ?? null,
        deployUrl: event.deployUrl ?? null,
        metadata: metadataValue,
        deployedAt: event.deployedAt,
      },
      update: {
        ...(connectionId ? { connectionId } : {}),
        serviceName: event.serviceName,
        environment: event.environment,
        status: event.status,
        ...(event.commitSha ? { commitSha: event.commitSha } : {}),
        ...(event.commitMessage ? { commitMessage: event.commitMessage } : {}),
        ...(event.commitAuthor ? { commitAuthor: event.commitAuthor } : {}),
        ...(event.branch ? { branch: event.branch } : {}),
        ...(event.deployUrl ? { deployUrl: event.deployUrl } : {}),
        ...(metadataValue ? { metadata: metadataValue } : {}),
        deployedAt: event.deployedAt,
      },
    });
  }
}
