import { Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DeployConnection, Deployment, DeployProvider } from '@prisma/client';
import {
  CreateDeployConnectionResponse,
  DeployConnectionView,
  DeploymentItem,
  RevealDeploySecretResponse,
  RotateDeploySecretResponse,
  SyncDeploymentsResponse,
  TestDeployConnectionResponse,
} from '@tracepulse/shared';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { CryptoService } from '../common/crypto.service';
import { ProjectAuthorizationService } from '../common/project-authorization.service';
import {
  CreateDeployConnectionDto,
  IngestDeploymentDto,
  UpdateDeployConnectionDto,
} from './dto/deployments.dto';
import {
  ParsedDeploymentEvent,
  RenderSignatureHeaders,
} from './deploy-webhook.util';
import { DeployProviderRegistry } from './providers/deploy-provider.registry';
import { VercelDeployAdapter } from './providers/vercel-deploy.adapter';
import { RenderDeployAdapter } from './providers/render-deploy.adapter';
import { CustomDeployAdapter } from './providers/custom-deploy.adapter';
import { DeployConnectionsService } from './deploy-connections.service';
import { DeployIngestionService } from './deploy-ingestion.service';
import { DeploySyncService } from './deploy-sync.service';

/**
 * Slim facade coordinating `DeployConnectionsService`, `DeployIngestionService`,
 * and `DeploySyncService` behind a backward-compatible API.
 */
@Injectable()
export class DeploymentsService {
  private readonly cryptoService: CryptoService;
  private readonly connectionsService: DeployConnectionsService;
  private readonly ingestionService: DeployIngestionService;
  private readonly syncService: DeploySyncService;

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    @Optional() cryptoService?: CryptoService,
    @Optional() projectAuth?: ProjectAuthorizationService,
    @Optional() registry?: DeployProviderRegistry,
    @Optional() connectionsService?: DeployConnectionsService,
    @Optional() ingestionService?: DeployIngestionService,
    @Optional() syncService?: DeploySyncService,
    @Optional() redisService?: RedisService,
  ) {
    this.cryptoService = cryptoService ?? new CryptoService(this.configService);
    const auth = projectAuth ?? new ProjectAuthorizationService(this.prisma);

    const activeRegistry = registry ?? new DeployProviderRegistry();
    if (!registry) {
      activeRegistry.register(new RenderDeployAdapter(activeRegistry));
      activeRegistry.register(
        new VercelDeployAdapter(
          this.prisma,
          this.configService,
          activeRegistry,
          this.cryptoService,
        ),
      );
      activeRegistry.register(new CustomDeployAdapter(activeRegistry));
    }

    this.ingestionService =
      ingestionService ??
      new DeployIngestionService(
        this.prisma,
        this.configService,
        activeRegistry,
        this.cryptoService,
        auth,
        redisService,
      );

    this.connectionsService =
      connectionsService ??
      new DeployConnectionsService(
        this.prisma,
        this.configService,
        activeRegistry,
        this.ingestionService,
        this.cryptoService,
        auth,
      );

    this.syncService =
      syncService ??
      new DeploySyncService(
        this.prisma,
        this.configService,
        activeRegistry,
        this.connectionsService,
        this.ingestionService,
        this.cryptoService,
      );
  }

  getEncryptionSecret(): string {
    return this.cryptoService.getEncryptionSecret();
  }

  buildWebhookUrl(provider: DeployProvider, webhookPublicId: string): string {
    return this.connectionsService.buildWebhookUrl(provider, webhookPublicId);
  }

  serializeConnection(conn: DeployConnection): DeployConnectionView {
    return this.connectionsService.serializeConnection(conn);
  }

  serializeDeployment(dep: Deployment): DeploymentItem {
    return this.ingestionService.serializeDeployment(dep);
  }

  async resolveOwnedProject(userId: string, projectId?: string) {
    return this.connectionsService.resolveOwnedProject(userId, projectId);
  }

  async resolveOwnedConnection(connectionId: string, userId: string) {
    return this.connectionsService.resolveOwnedConnection(connectionId, userId);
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
    return this.ingestionService.listDeployments(userId, options);
  }

  async listConnections(
    userId: string,
    projectId?: string,
  ): Promise<DeployConnectionView[]> {
    return this.connectionsService.listConnections(userId, projectId);
  }

  async createConnection(
    userId: string,
    dto: CreateDeployConnectionDto,
  ): Promise<CreateDeployConnectionResponse> {
    return this.connectionsService.createConnection(userId, dto);
  }

  async updateConnection(
    userId: string,
    connectionId: string,
    dto: UpdateDeployConnectionDto,
  ): Promise<DeployConnectionView> {
    return this.connectionsService.updateConnection(userId, connectionId, dto);
  }

  async revealConnectionSecret(
    userId: string,
    connectionId: string,
  ): Promise<RevealDeploySecretResponse> {
    return this.connectionsService.revealConnectionSecret(userId, connectionId);
  }

  async rotateConnectionSecret(
    userId: string,
    connectionId: string,
  ): Promise<RotateDeploySecretResponse> {
    return this.connectionsService.rotateConnectionSecret(userId, connectionId);
  }

  async upsertInstallationConnection(
    projectId: string,
    provider: DeployProvider,
    externalServiceId: string,
    displayName: string,
    encryptedToken: string,
  ) {
    return this.connectionsService.upsertInstallationConnection(
      projectId,
      provider,
      externalServiceId,
      displayName,
      encryptedToken,
    );
  }

  async deleteConnection(
    userId: string,
    connectionId: string,
  ): Promise<{ deleted: boolean; id: string }> {
    return this.connectionsService.deleteConnection(userId, connectionId);
  }

  async testConnection(
    userId: string,
    connectionId: string,
  ): Promise<TestDeployConnectionResponse> {
    return this.connectionsService.testConnection(userId, connectionId);
  }

  async syncConnection(
    userId: string,
    connectionId: string,
  ): Promise<SyncDeploymentsResponse> {
    return this.syncService.syncConnection(userId, connectionId);
  }

  async syncAllEnabledConnections() {
    return this.syncService.syncAllEnabledConnections();
  }

  async ingestGenericDeployment(
    rawApiKey: string | undefined,
    dto: IngestDeploymentDto,
  ): Promise<DeploymentItem> {
    return this.ingestionService.ingestGenericDeployment(rawApiKey, dto);
  }

  async handleVercelWebhook(
    webhookPublicId: string,
    rawBody: Buffer | string,
    parsedBody: any,
    signatureHeader: string | undefined,
  ): Promise<{ received: true; deployment: DeploymentItem }> {
    return this.ingestionService.handleProviderWebhook(
      DeployProvider.VERCEL,
      webhookPublicId,
      rawBody,
      parsedBody,
      { vercelSignature: signatureHeader },
    );
  }

  async handleRenderWebhook(
    webhookPublicId: string,
    rawBody: Buffer | string,
    parsedBody: any,
    headers: RenderSignatureHeaders,
  ): Promise<{ received: true; deployment: DeploymentItem }> {
    return this.ingestionService.handleProviderWebhook(
      DeployProvider.RENDER,
      webhookPublicId,
      rawBody,
      parsedBody,
      { renderHeaders: headers },
    );
  }

  async upsertDeployment(
    projectId: string,
    connectionId: string | null,
    provider: DeployProvider,
    event: ParsedDeploymentEvent,
  ): Promise<Deployment> {
    return this.ingestionService.upsertDeployment(
      projectId,
      connectionId,
      provider,
      event,
    );
  }
}
