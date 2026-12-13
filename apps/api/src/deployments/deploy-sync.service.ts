import {
  BadGatewayException,
  BadRequestException,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DeployConnection, Deployment, DeployProvider } from '@prisma/client';
import { SyncDeploymentsResponse } from '@tracepulse/shared';
import { PrismaService } from '../prisma/prisma.service';
import { CryptoService } from '../common/crypto.service';
import { DeployProviderRegistry } from './providers/deploy-provider.registry';
import { DeployConnectionsService } from './deploy-connections.service';
import { DeployIngestionService } from './deploy-ingestion.service';

/**
 * Manages background polling synchronization and on-demand deployment syncs
 * across all sync-capable `DeployProviderAdapter`s.
 */
@Injectable()
export class DeploySyncService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DeploySyncService.name);
  private warmupTimer: NodeJS.Timeout | null = null;
  private syncInterval: NodeJS.Timeout | null = null;
  private isSyncRunning = false;
  private readonly cryptoService: CryptoService;

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly registry: DeployProviderRegistry,
    private readonly connectionsService: DeployConnectionsService,
    private readonly ingestionService: DeployIngestionService,
    @Optional() cryptoService?: CryptoService,
  ) {
    this.cryptoService = cryptoService ?? new CryptoService(this.configService);
  }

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

  async syncConnection(
    userId: string,
    connectionId: string,
  ): Promise<SyncDeploymentsResponse> {
    const conn = await this.connectionsService.resolveOwnedConnection(
      connectionId,
      userId,
    );

    const adapter = this.registry.get(conn.provider);
    if (!adapter || !adapter.supportsApiSync || !adapter.fetchDeployments) {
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
      connection: this.connectionsService.serializeConnection(updatedConn),
      syncedCount: deployments.length,
      deployments: deployments.map((d) =>
        this.ingestionService.serializeDeployment(d),
      ),
    };
  }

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
      const syncableProviders = this.registry.getSyncableProviders();
      const providersToQuery =
        syncableProviders.length > 0
          ? syncableProviders
          : [DeployProvider.RENDER, DeployProvider.VERCEL];

      const connections = await this.prisma.deployConnection.findMany({
        where: {
          isEnabled: true,
          provider: { in: providersToQuery },
          apiTokenEncrypted: { not: null },
        },
        orderBy: { updatedAt: 'asc' },
      });

      for (const conn of connections) {
        const adapter = this.registry.get(conn.provider);
        if (!adapter || !adapter.supportsApiSync) {
          continue;
        }
        if (adapter.canBackgroundSync && !adapter.canBackgroundSync(conn)) {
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
    const adapter = this.registry.getOrThrow(conn.provider);
    if (!adapter.fetchDeployments) {
      throw new BadRequestException(
        `Provider ${conn.provider} does not support API sync.`,
      );
    }

    let apiToken: string;
    try {
      apiToken = this.cryptoService.decrypt(conn.apiTokenEncrypted!);
    } catch {
      throw new BadRequestException(
        'Stored API token could not be decrypted. Reconnect or update the API token.',
      );
    }
    if (adapter.prepareSyncToken) {
      apiToken = await adapter.prepareSyncToken(conn, apiToken);
    }

    try {
      const parsedEvents = await adapter.fetchDeployments(conn, apiToken);

      const deployments: Deployment[] = [];
      for (const evt of parsedEvents) {
        const record = await this.ingestionService.upsertDeployment(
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
}
