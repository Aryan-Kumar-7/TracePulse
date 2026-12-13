import {
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  Deployment,
  DeployProvider,
  DeployStatus,
  Prisma,
} from '@prisma/client';
import { DeploymentItem } from '@tracepulse/shared';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { CryptoService } from '../common/crypto.service';
import { ProjectAuthorizationService } from '../common/project-authorization.service';
import { checkRateLimit } from '../common/rate-limit.guard';
import { sanitizeHttpUrl } from '../common/url-safety.util';
import { hashApiKey } from '../auth/api-key.util';
import { IngestDeploymentDto } from './dto/deployments.dto';
import { ParsedDeploymentEvent } from './deploy-webhook.util';
import { DeployWebhookHeaders } from './providers/deploy-provider.adapter';
import { DeployProviderRegistry } from './providers/deploy-provider.registry';

/**
 * Handles deployment querying, CI/CD generic ingestion, and signature-verified
 * provider webhook ingestion via `DeployProviderRegistry`.
 */
@Injectable()
export class DeployIngestionService {
  private readonly logger = new Logger(DeployIngestionService.name);
  private readonly cryptoService: CryptoService;
  private readonly projectAuth: ProjectAuthorizationService;

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly registry: DeployProviderRegistry,
    @Optional() cryptoService?: CryptoService,
    @Optional() projectAuth?: ProjectAuthorizationService,
    @Optional() private readonly redisService?: RedisService,
  ) {
    this.cryptoService = cryptoService ?? new CryptoService(this.configService);
    this.projectAuth = projectAuth ?? new ProjectAuthorizationService(this.prisma);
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

  async listDeployments(
    userId: string,
    options?: {
      projectId?: string;
      environment?: string;
      provider?: DeployProvider;
      limit?: number;
    },
  ): Promise<DeploymentItem[]> {
    const project = await this.projectAuth.resolveOwnedProject(
      userId,
      options?.projectId,
      {
        forbiddenMessage:
          'You do not have permission to manage deployments for this project.',
      },
    );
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
      select: { id: true, projectId: true, rateLimit: true },
    });

    if (!apiKey) {
      throw new UnauthorizedException(
        'Invalid or revoked TracePulse API Key. Check your x-tracepulse-key header.',
      );
    }

    if (apiKey.rateLimit && apiKey.rateLimit > 0) {
      await checkRateLimit(
        this.redisService,
        `ratelimit:apikey:${apiKey.id}`,
        apiKey.rateLimit,
        60,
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
      deployUrl: sanitizeHttpUrl(dto.deployUrl) || null,
      deployedAt: safeDeployedAt,
      metadata: dto.metadata,
    });

    return this.serializeDeployment(record);
  }

  /**
   * Unified webhook handler for any registered `DeployProviderAdapter`
   * supporting webhook signature verification and payload normalization.
   */
  async handleProviderWebhook(
    provider: DeployProvider,
    webhookPublicId: string,
    rawBody: Buffer | string,
    parsedBody: any,
    headers: DeployWebhookHeaders,
  ): Promise<{ received: true; deployment: DeploymentItem }> {
    const providerLabel =
      provider.charAt(0) + provider.slice(1).toLowerCase();

    const conn = await this.prisma.deployConnection.findUnique({
      where: { webhookPublicId },
    });

    if (!conn || conn.provider !== provider) {
      throw new NotFoundException(
        `${providerLabel} deployment webhook endpoint not found.`,
      );
    }

    if (!conn.isEnabled) {
      throw new ForbiddenException('Deployment connection is currently disabled.');
    }

    const adapter = this.registry.getOrThrow(provider);
    if (!adapter.verifyWebhookSignature || !adapter.parseWebhookPayload) {
      throw new ForbiddenException(
        `${providerLabel} webhook ingestion is not supported.`,
      );
    }

    const secret = this.cryptoService.decrypt(conn.webhookSecretEncrypted);

    if (!adapter.verifyWebhookSignature(rawBody, headers, secret)) {
      const rejectionMsg =
        provider === DeployProvider.VERCEL
          ? 'Rejected webhook due to invalid x-vercel-signature.'
          : `Rejected webhook due to invalid ${providerLabel} webhook signature.`;

      await this.prisma.deployConnection
        .update({
          where: { id: conn.id },
          data: { lastError: rejectionMsg },
        })
        .catch(() => {});

      throw new UnauthorizedException(
        `Invalid ${providerLabel} webhook signature.`,
      );
    }

    const parsed = adapter.parseWebhookPayload(parsedBody, conn.displayName);
    const deployment = await this.upsertDeployment(
      conn.projectId,
      conn.id,
      provider,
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
      `Ingested ${providerLabel} deployment ${parsed.externalDeployId} (${parsed.status}) for project ${conn.projectId}`,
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
