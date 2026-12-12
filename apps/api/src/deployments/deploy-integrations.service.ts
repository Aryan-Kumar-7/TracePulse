import { Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DeployIntegrationsStatus } from '@tracepulse/shared';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { CryptoService } from '../common/crypto.service';
import { ProjectAuthorizationService } from '../common/project-authorization.service';
import { DeploymentsService } from './deployments.service';
import { VercelIntegrationService } from './vercel-integration.service';
import { RenderIntegrationService } from './render-integration.service';

/**
 * Thin facade coordinating `VercelIntegrationService` and `RenderIntegrationService`.
 */
@Injectable()
export class DeployIntegrationsService {
  private readonly cryptoService: CryptoService;
  private readonly projectAuth: ProjectAuthorizationService;
  private readonly vercelIntegration: VercelIntegrationService;
  private readonly renderIntegration: RenderIntegrationService;

  constructor(
    private readonly prisma: PrismaService,
    private readonly redisService: RedisService,
    private readonly configService: ConfigService,
    private readonly deploymentsService: DeploymentsService,
    @Optional() cryptoService?: CryptoService,
    @Optional() projectAuth?: ProjectAuthorizationService,
    @Optional() vercelIntegration?: VercelIntegrationService,
    @Optional() renderIntegration?: RenderIntegrationService,
  ) {
    this.cryptoService = cryptoService ?? new CryptoService(this.configService);
    this.projectAuth = projectAuth ?? new ProjectAuthorizationService(this.prisma);
    this.vercelIntegration =
      vercelIntegration ??
      new VercelIntegrationService(
        this.prisma,
        this.redisService,
        this.configService,
        this.deploymentsService,
        this.cryptoService,
        this.projectAuth,
      );
    this.renderIntegration =
      renderIntegration ??
      new RenderIntegrationService(
        this.prisma,
        this.configService,
        this.deploymentsService,
        this.cryptoService,
        this.projectAuth,
      );
  }

  getFrontendUrl(): string {
    return this.cryptoService.getFrontendUrl();
  }

  isVercelOAuthConfigured(): boolean {
    return this.vercelIntegration.isOAuthConfigured();
  }

  async getStatus(
    userId: string,
    projectId?: string,
  ): Promise<DeployIntegrationsStatus> {
    const project = await this.projectAuth.resolveOwnedProject(
      userId,
      projectId,
      {
        include: {
          vercelInstallation: true,
          renderInstallation: true,
        },
        forbiddenMessage:
          'You do not have permission to manage integrations for this project.',
      },
    );

    if (!project) {
      return {
        isVercelOAuthConfigured: this.isVercelOAuthConfigured(),
        project: null,
        connections: [],
      };
    }

    const connections = await this.deploymentsService.listConnections(
      userId,
      project.id,
    );

    return {
      isVercelOAuthConfigured: this.isVercelOAuthConfigured(),
      project: {
        id: project.id,
        name: project.name,
        slug: project.slug,
        vercelInstallation: project.vercelInstallation
          ? {
              id: project.vercelInstallation.id,
              configurationId: project.vercelInstallation.configurationId,
              teamId: project.vercelInstallation.teamId,
              accountName: project.vercelInstallation.accountName,
            }
          : null,
        renderInstallation: project.renderInstallation
          ? {
              id: project.renderInstallation.id,
              ownerId: project.renderInstallation.ownerId,
              accountName: project.renderInstallation.accountName,
            }
          : null,
      },
      connections,
    };
  }

  async createVercelAuthorizeUrl(userId: string, projectId?: string) {
    return this.vercelIntegration.createAuthorizeUrl(userId, projectId);
  }

  async handleVercelOAuthCallback(
    code: string,
    state: string,
    configurationIdParam?: string,
    teamIdParam?: string,
  ) {
    return this.vercelIntegration.handleOAuthCallback(
      code,
      state,
      configurationIdParam,
      teamIdParam,
    );
  }

  async connectVercelWithToken(
    userId: string,
    projectId: string,
    rawToken: string,
  ) {
    return this.vercelIntegration.connectWithToken(userId, projectId, rawToken);
  }

  async listVercelProjects(userId: string, projectId: string) {
    return this.vercelIntegration.listProjects(userId, projectId);
  }

  async linkVercelProject(
    userId: string,
    projectId: string,
    vercelProjectId: string,
    vercelProjectName: string,
  ) {
    return this.vercelIntegration.linkProject(
      userId,
      projectId,
      vercelProjectId,
      vercelProjectName,
    );
  }

  async disconnectVercel(userId: string, projectId: string) {
    return this.vercelIntegration.disconnect(userId, projectId);
  }

  async connectRenderAccount(
    userId: string,
    projectId: string,
    rawApiKey: string,
  ) {
    return this.renderIntegration.connectAccount(userId, projectId, rawApiKey);
  }

  async listRenderServices(userId: string, projectId: string) {
    return this.renderIntegration.listServices(userId, projectId);
  }

  async linkRenderService(
    userId: string,
    projectId: string,
    renderServiceId: string,
    renderServiceName: string,
  ) {
    return this.renderIntegration.linkService(
      userId,
      projectId,
      renderServiceId,
      renderServiceName,
    );
  }

  async disconnectRender(userId: string, projectId: string) {
    return this.renderIntegration.disconnect(userId, projectId);
  }
}
