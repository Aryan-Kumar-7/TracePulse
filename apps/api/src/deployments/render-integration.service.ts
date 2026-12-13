import {
  BadGatewayException,
  BadRequestException,
  Injectable,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DeployProvider } from '@prisma/client';
import { DiscoveredRenderService } from '@tracepulse/shared';
import { PrismaService } from '../prisma/prisma.service';
import { CryptoService } from '../common/crypto.service';
import { ProjectAuthorizationService } from '../common/project-authorization.service';
import { DeploymentsService } from './deployments.service';
import { DeployConnectionsService } from './deploy-connections.service';
import { DeployIngestionService } from './deploy-ingestion.service';
import { DeployProviderRegistry } from './providers/deploy-provider.registry';

/**
 * Handles Render API key validation, workspace service discovery,
 * and Render service linking.
 */
@Injectable()
export class RenderIntegrationService {
  private readonly cryptoService: CryptoService;
  private readonly projectAuth: ProjectAuthorizationService;
  private readonly connectionsService: DeployConnectionsService;

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly deploymentsService: DeploymentsService,
    @Optional() cryptoService?: CryptoService,
    @Optional() projectAuth?: ProjectAuthorizationService,
    @Optional() connectionsService?: DeployConnectionsService,
  ) {
    this.cryptoService = cryptoService ?? new CryptoService(this.configService);
    this.projectAuth = projectAuth ?? new ProjectAuthorizationService(this.prisma);
    const registry = new DeployProviderRegistry();
    this.connectionsService =
      connectionsService ??
      new DeployConnectionsService(
        this.prisma,
        this.configService,
        registry,
        new DeployIngestionService(
          this.prisma,
          this.configService,
          registry,
          this.cryptoService,
          this.projectAuth,
        ),
        this.cryptoService,
        this.projectAuth,
      );
  }

  async connectAccount(
    userId: string,
    projectId: string,
    rawApiKey: string,
  ) {
    const apiKey = rawApiKey?.trim();
    if (!apiKey) {
      throw new BadRequestException('Render API key is required.');
    }

    const project = await this.projectAuth.verifyProjectOwnership(
      projectId,
      userId,
      'You do not have permission to manage integrations for this project.',
    );

    const RENDER_API_TIMEOUT_MS = 10_000;
    const headers = {
      Authorization: `Bearer ${apiKey}`,
      Accept: 'application/json',
    };

    let ownersRes: Response;
    try {
      ownersRes = await fetch(
        'https://api.render.com/v1/owners?limit=1',
        { headers, signal: AbortSignal.timeout(RENDER_API_TIMEOUT_MS) },
      );

      if (!ownersRes.ok) {
        const svcCheck = await fetch(
          'https://api.render.com/v1/services?limit=1',
          { headers, signal: AbortSignal.timeout(RENDER_API_TIMEOUT_MS) },
        );
        if (!svcCheck.ok) {
          throw new UnauthorizedException(
            `Invalid Render API key (HTTP ${ownersRes.status}).`,
          );
        }
      }
    } catch (err) {
      if (err instanceof UnauthorizedException) {
        throw err;
      }
      throw new BadGatewayException(
        'Timed out or failed to reach Render API while verifying key.',
      );
    }

    let accountName = 'Render Workspace';
    let renderOwnerSlug = 'workspace';
    if (ownersRes.ok) {
      const ownersJson = (await ownersRes.json().catch(() => [])) as any[];
      const firstOwner = Array.isArray(ownersJson)
        ? ownersJson[0]?.owner || ownersJson[0]
        : null;
      if (firstOwner?.name || firstOwner?.email) {
        accountName = String(firstOwner.name || firstOwner.email);
      }
      if (firstOwner?.id) {
        renderOwnerSlug = String(firstOwner.id);
      }
    }

    const ownerId = `${project.id}:${renderOwnerSlug}`;
    const apiTokenEncrypted = this.cryptoService.encrypt(apiKey);

    const installation = await this.prisma.renderInstallation.upsert({
      where: { ownerId },
      create: {
        ownerId,
        accountName,
        apiTokenEncrypted,
      },
      update: {
        accountName,
        apiTokenEncrypted,
      },
    });

    await this.prisma.project.update({
      where: { id: project.id },
      data: { renderInstallationId: installation.id },
    });

    return {
      projectId: project.id,
      installation: {
        id: installation.id,
        ownerId: installation.ownerId,
        accountName: installation.accountName,
      },
    };
  }

  async listServices(
    userId: string,
    projectId: string,
  ): Promise<{ accountName: string; services: DiscoveredRenderService[] }> {
    const project = await this.projectAuth.resolveOwnedProject(
      userId,
      projectId,
      {
        include: { renderInstallation: true },
        forbiddenMessage:
          'You do not have permission to manage integrations for this project.',
      },
    );

    if (!project?.renderInstallation) {
      throw new BadRequestException(
        'Render is not connected for this project yet.',
      );
    }

    const token = this.cryptoService.decrypt(
      project.renderInstallation.apiTokenEncrypted,
    );

    let res: Response;
    try {
      res = await fetch('https://api.render.com/v1/services?limit=50', {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new BadGatewayException(
        'Timed out or failed to reach Render API while listing services.',
      );
    }

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new BadGatewayException(
        `Failed to fetch Render services (HTTP ${res.status}${text ? `: ${text.slice(0, 120)}` : ''}).`,
      );
    }

    const rows = (await res.json()) as any[];
    const items = Array.isArray(rows) ? rows : [];

    return {
      accountName: project.renderInstallation.accountName,
      services: items.map((entry) => {
        const svc = entry?.service || entry;
        return {
          id: String(svc.id),
          name: String(svc.name || svc.slug || svc.id),
          type: svc.type ? String(svc.type) : null,
          branch: svc.branch ? String(svc.branch) : null,
          url: svc.serviceDetails?.url ? String(svc.serviceDetails.url) : null,
        };
      }),
    };
  }

  async linkService(
    userId: string,
    projectId: string,
    renderServiceId: string,
    renderServiceName: string,
  ) {
    const project = await this.projectAuth.resolveOwnedProject(
      userId,
      projectId,
      {
        include: { renderInstallation: true },
        forbiddenMessage:
          'You do not have permission to manage integrations for this project.',
      },
    );

    if (!project?.renderInstallation) {
      throw new BadRequestException(
        'Connect Render first before linking a Render service.',
      );
    }

    const connection = await this.connectionsService.upsertInstallationConnection(
      project.id,
      DeployProvider.RENDER,
      renderServiceId.trim(),
      renderServiceName.trim(),
      project.renderInstallation.apiTokenEncrypted,
    );

    return this.deploymentsService.syncConnection(userId, connection.id);
  }

  async disconnect(userId: string, projectId: string) {
    const project = await this.projectAuth.verifyProjectOwnership(
      projectId,
      userId,
      'You do not have permission to manage integrations for this project.',
    );

    await this.prisma.project.update({
      where: { id: project.id },
      data: { renderInstallationId: null },
    });

    return { disconnected: true, projectId: project.id };
  }
}
