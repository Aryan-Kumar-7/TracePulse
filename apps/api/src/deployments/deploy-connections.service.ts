import {
  BadRequestException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  DeployConnection,
  DeployProvider,
  Prisma,
} from '@prisma/client';
import {
  CreateDeployConnectionResponse,
  DeployConnectionView,
  RevealDeploySecretResponse,
  RotateDeploySecretResponse,
  TestDeployConnectionResponse,
} from '@tracepulse/shared';
import * as crypto from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { CryptoService } from '../common/crypto.service';
import { ProjectAuthorizationService } from '../common/project-authorization.service';
import {
  CreateDeployConnectionDto,
  UpdateDeployConnectionDto,
} from './dto/deployments.dto';
import {
  generateWebhookPublicId,
  generateWebhookSecret,
  maskSecretValue,
} from './deploy-webhook.util';
import { DeployProviderRegistry } from './providers/deploy-provider.registry';
import { DeployIngestionService } from './deploy-ingestion.service';

/**
 * Manages CRUD operations, secret rotation/reveal, serialization,
 * and simulated test events for per-project deployment connections.
 */
@Injectable()
export class DeployConnectionsService {
  private readonly cryptoService: CryptoService;
  private readonly projectAuth: ProjectAuthorizationService;

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly registry: DeployProviderRegistry,
    private readonly ingestionService: DeployIngestionService,
    @Optional() cryptoService?: CryptoService,
    @Optional() projectAuth?: ProjectAuthorizationService,
  ) {
    this.cryptoService = cryptoService ?? new CryptoService(this.configService);
    this.projectAuth = projectAuth ?? new ProjectAuthorizationService(this.prisma);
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
    const adapter = this.registry.get(provider);
    if (adapter) {
      return adapter.buildWebhookUrl(base, webhookPublicId);
    }
    return `${base}/v1/deployments/ingest`;
  }

  serializeConnection(conn: DeployConnection): DeployConnectionView {
    let apiTokenMasked: string | null = null;
    if (conn.apiTokenEncrypted) {
      try {
        const plainToken = this.cryptoService.decrypt(conn.apiTokenEncrypted);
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

  async resolveOwnedProject(userId: string, projectId?: string) {
    return this.projectAuth.resolveOwnedProject(userId, projectId, {
      forbiddenMessage:
        'You do not have permission to manage deployments for this project.',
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

    this.projectAuth.assertOwner(
      connection.project.ownerId,
      userId,
      'You do not have permission to access this deployment connection.',
    );

    return connection;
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

    const webhookPublicId = generateWebhookPublicId();
    const plainWebhookSecret = generateWebhookSecret();
    const webhookSecretEncrypted = this.cryptoService.encrypt(plainWebhookSecret);

    const trimmedToken = dto.apiToken?.trim();
    const apiTokenEncrypted = trimmedToken
      ? this.cryptoService.encrypt(trimmedToken)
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
        ? this.cryptoService.encrypt(trimmed)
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
    let plainSecret: string;
    try {
      plainSecret = this.cryptoService.decrypt(conn.webhookSecretEncrypted);
    } catch {
      throw new BadRequestException(
        'Stored webhook secret could not be decrypted. Rotate the webhook secret to generate a new one.',
      );
    }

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
    const webhookSecretEncrypted = this.cryptoService.encrypt(plainSecret);

    const updated = await this.prisma.deployConnection.update({
      where: { id: connectionId },
      data: { webhookSecretEncrypted },
    });

    return {
      connection: this.serializeConnection(updated),
      webhookSecret: plainSecret,
    };
  }

  async upsertInstallationConnection(
    projectId: string,
    provider: DeployProvider,
    externalServiceId: string,
    displayName: string,
    encryptedToken: string,
  ) {
    const existing = await this.prisma.deployConnection.findFirst({
      where: {
        projectId,
        provider,
        externalServiceId,
      },
    });

    if (existing) {
      return this.prisma.deployConnection.update({
        where: { id: existing.id },
        data: {
          displayName,
          apiTokenEncrypted: encryptedToken,
          isEnabled: true,
        },
      });
    }

    const webhookSecretEncrypted = this.cryptoService.encrypt(
      generateWebhookSecret(),
    );

    return this.prisma.deployConnection.create({
      data: {
        projectId,
        provider,
        displayName,
        webhookPublicId: generateWebhookPublicId(),
        webhookSecretEncrypted,
        apiTokenEncrypted: encryptedToken,
        externalServiceId,
        isEnabled: true,
      },
    });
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

    const adapter = this.registry.getOrThrow(conn.provider);
    const simulated = adapter.buildSimulatedDeployment(
      conn,
      shortRand,
      fakeSha,
      now,
    );

    const deployment = await this.ingestionService.upsertDeployment(
      conn.projectId,
      conn.id,
      conn.provider,
      simulated,
    );

    const updatedConn = await this.prisma.deployConnection.update({
      where: { id: conn.id },
      data: {
        lastWebhookAt: now,
        lastError: null,
      },
    });

    return {
      connection: this.serializeConnection(updatedConn),
      deployment: this.ingestionService.serializeDeployment(deployment),
    };
  }
}
