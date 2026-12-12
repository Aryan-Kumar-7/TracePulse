import {
  BadGatewayException,
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DeployProvider } from '@prisma/client';
import {
  DeployIntegrationsStatus,
  DiscoveredRenderService,
  DiscoveredVercelProject,
} from '@tracepulse/shared';
import * as crypto from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { DEV_DEFAULT_JWT_SECRET } from '../config/auth.config';
import {
  decryptWebhookUrl,
  encryptWebhookUrl,
} from '../notifications/webhook-crypto.util';
import { DeploymentsService } from './deployments.service';
import {
  generateWebhookPublicId,
  generateWebhookSecret,
} from './deploy-webhook.util';

const VERCEL_OAUTH_STATE_PREFIX = 'vercel:oauth:state:';
const VERCEL_OAUTH_STATE_TTL_SECONDS = 600;
const API_TIMEOUT_MS = 10_000;

@Injectable()
export class DeployIntegrationsService {
  private readonly logger = new Logger(DeployIntegrationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly redisService: RedisService,
    private readonly configService: ConfigService,
    private readonly deploymentsService: DeploymentsService,
  ) {}

  private getVercelClientId(): string | undefined {
    return (
      this.configService?.get<string>('VERCEL_CLIENT_ID')?.trim() ||
      process.env.VERCEL_CLIENT_ID?.trim() ||
      undefined
    );
  }

  private getVercelClientSecret(): string | undefined {
    return (
      this.configService?.get<string>('VERCEL_CLIENT_SECRET')?.trim() ||
      process.env.VERCEL_CLIENT_SECRET?.trim() ||
      undefined
    );
  }

  private getVercelIntegrationSlug(): string | undefined {
    return (
      this.configService?.get<string>('VERCEL_INTEGRATION_SLUG')?.trim() ||
      process.env.VERCEL_INTEGRATION_SLUG?.trim() ||
      undefined
    );
  }

  private getVercelRedirectUri(): string {
    return (
      this.configService?.get<string>('VERCEL_REDIRECT_URI')?.trim() ||
      process.env.VERCEL_REDIRECT_URI?.trim() ||
      'http://localhost:4000/v1/integrations/deployments/vercel/oauth/callback'
    );
  }

  getFrontendUrl(): string {
    const raw =
      this.configService?.get<string>('auth.frontendUrl')?.trim() ||
      process.env.FRONTEND_URL?.trim() ||
      process.env.WEB_APP_URL?.trim() ||
      'http://localhost:3000';
    return raw.replace(/\/+$/, '');
  }

  private getStateSigningSecret(): string {
    return (
      this.configService?.get<string>('auth.jwtSecret')?.trim() ||
      process.env.JWT_SECRET?.trim() ||
      DEV_DEFAULT_JWT_SECRET
    );
  }

  isVercelOAuthConfigured(): boolean {
    return Boolean(this.getVercelClientId() && this.getVercelClientSecret());
  }

  private signNonce(nonce: string): string {
    return crypto
      .createHmac('sha256', this.getStateSigningSecret())
      .update(nonce, 'utf8')
      .digest('hex');
  }

  private verifySignedState(state: string): string {
    const parts = state.split('.');
    if (parts.length !== 2 || !parts[0] || !parts[1]) {
      throw new UnauthorizedException('Malformed Vercel OAuth state parameter.');
    }

    const [nonce, providedSig] = parts;
    const expectedSig = this.signNonce(nonce);

    const providedBuf = Buffer.from(providedSig, 'utf8');
    const expectedBuf = Buffer.from(expectedSig, 'utf8');

    if (
      providedBuf.length !== expectedBuf.length ||
      !crypto.timingSafeEqual(providedBuf, expectedBuf)
    ) {
      throw new UnauthorizedException('Invalid Vercel OAuth state signature.');
    }

    return nonce;
  }

  private async resolveOwnedProjectWithInstallations(
    userId: string,
    projectId?: string,
  ) {
    if (projectId) {
      const project = await this.prisma.project.findUnique({
        where: { id: projectId },
        include: {
          vercelInstallation: true,
          renderInstallation: true,
        },
      });

      if (!project) {
        throw new NotFoundException(`Project with ID "${projectId}" not found.`);
      }

      if (project.ownerId !== userId) {
        throw new ForbiddenException(
          'You do not have permission to manage integrations for this project.',
        );
      }

      return project;
    }

    return this.prisma.project.findFirst({
      where: { ownerId: userId },
      orderBy: { createdAt: 'asc' },
      include: {
        vercelInstallation: true,
        renderInstallation: true,
      },
    });
  }

  /**
   * Returns 1-click Vercel & Render installation status plus linked deployment connections.
   */
  async getStatus(
    userId: string,
    projectId?: string,
  ): Promise<DeployIntegrationsStatus> {
    const project = await this.resolveOwnedProjectWithInstallations(
      userId,
      projectId,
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

  /**
   * Generates a 1-click Vercel Integration OAuth URL bound to an owned project
   * via a single-use HMAC-signed Redis state token.
   */
  async createVercelAuthorizeUrl(
    userId: string,
    projectId?: string,
  ): Promise<string> {
    if (!this.isVercelOAuthConfigured()) {
      throw new BadRequestException(
        'Vercel 1-Click OAuth is not configured on this server (missing VERCEL_CLIENT_ID / VERCEL_CLIENT_SECRET).',
      );
    }

    const project = await this.deploymentsService.resolveOwnedProject(
      userId,
      projectId,
    );
    if (!project) {
      throw new NotFoundException(
        'No project found for the authenticated user to connect Vercel.',
      );
    }

    const nonce = crypto.randomBytes(24).toString('hex');
    const codeVerifier = crypto.randomBytes(32).toString('base64url');
    const codeChallenge = crypto
      .createHash('sha256')
      .update(codeVerifier)
      .digest('base64url');

    await this.redisService.setWithTtl(
      `${VERCEL_OAUTH_STATE_PREFIX}${nonce}`,
      JSON.stringify({ userId, projectId: project.id, codeVerifier }),
      VERCEL_OAUTH_STATE_TTL_SECONDS,
    );

    const state = `${nonce}.${this.signNonce(nonce)}`;
    const slug = this.getVercelIntegrationSlug();

    if (slug) {
      const params = new URLSearchParams({ state });
      return `https://vercel.com/integrations/${encodeURIComponent(slug)}/new?${params.toString()}`;
    }

    const params = new URLSearchParams({
      client_id: this.getVercelClientId()!,
      redirect_uri: this.getVercelRedirectUri(),
      response_type: 'code',
      scope: 'openid email profile offline_access',
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
      state,
    });
    return `https://vercel.com/oauth/authorize?${params.toString()}`;
  }

  /**
   * Exchanges the Vercel OAuth callback code, stores the encrypted installation token,
   * and binds it to the initiating project.
   */
  async handleVercelOAuthCallback(
    code: string,
    state: string,
    configurationIdParam?: string,
    teamIdParam?: string,
  ): Promise<{
    projectId: string;
    accountName: string;
    configurationId: string;
  }> {
    if (!this.isVercelOAuthConfigured()) {
      throw new BadRequestException(
        'Vercel 1-Click OAuth is not configured on this server.',
      );
    }

    if (!code || !state) {
      throw new BadRequestException(
        'Missing Vercel OAuth code or state parameter.',
      );
    }

    const nonce = this.verifySignedState(state);
    const storedRaw = await this.redisService.getAndDelete(
      `${VERCEL_OAUTH_STATE_PREFIX}${nonce}`,
    );

    if (!storedRaw) {
      throw new UnauthorizedException(
        'Vercel OAuth session expired or already used. Please try connecting again.',
      );
    }

    const parsedState = JSON.parse(storedRaw) as {
      userId: string;
      projectId: string;
      codeVerifier?: string;
    };

    const project = await this.prisma.project.findUnique({
      where: { id: parsedState.projectId },
      select: { id: true, ownerId: true },
    });

    if (!project || project.ownerId !== parsedState.userId) {
      throw new ForbiddenException(
        'You do not have permission to link Vercel to this project.',
      );
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), API_TIMEOUT_MS);
    const isMarketplaceIntegration = Boolean(this.getVercelIntegrationSlug());

    let tokenData: any;
    try {
      const tokenEndpoint = isMarketplaceIntegration
        ? 'https://api.vercel.com/v2/oauth/access_token'
        : 'https://api.vercel.com/login/oauth/token';

      const bodyParams = new URLSearchParams({
        client_id: this.getVercelClientId()!,
        client_secret: this.getVercelClientSecret()!,
        code,
        redirect_uri: this.getVercelRedirectUri(),
        ...(isMarketplaceIntegration
          ? {}
          : {
              grant_type: 'authorization_code',
              ...(parsedState.codeVerifier
                ? { code_verifier: parsedState.codeVerifier }
                : {}),
            }),
      });

      const response = await fetch(tokenEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: bodyParams.toString(),
        signal: controller.signal,
      });
      tokenData = await response.json().catch(() => ({}));
      if (!response.ok || !tokenData?.access_token) {
        throw new BadGatewayException(
          tokenData?.error_description ||
            tokenData?.error?.message ||
            `Vercel OAuth token exchange failed (HTTP ${response.status}).`,
        );
      }
    } finally {
      clearTimeout(timeout);
    }

    const accessToken = String(tokenData.access_token);
    const refreshToken =
      typeof tokenData.refresh_token === 'string' && tokenData.refresh_token
        ? tokenData.refresh_token
        : null;
    const tokenExpiresAt =
      typeof tokenData.expires_in === 'number' && Number.isFinite(tokenData.expires_in)
        ? new Date(Date.now() + tokenData.expires_in * 1000)
        : null;
    const teamId =
      teamIdParam?.trim() ||
      (typeof tokenData.team_id === 'string' ? tokenData.team_id : null);
    const configurationId =
      configurationIdParam?.trim() ||
      (typeof tokenData.installation_id === 'string'
        ? tokenData.installation_id
        : `oauth_${project.id}`);

    const accountName = await this.fetchVercelAccountName(accessToken, teamId);
    const encSecret = this.deploymentsService.getEncryptionSecret();
    const accessTokenEncrypted = encryptWebhookUrl(accessToken, encSecret);
    const refreshTokenEncrypted = refreshToken
      ? encryptWebhookUrl(refreshToken, encSecret)
      : null;

    const installation = await this.prisma.vercelInstallation.upsert({
      where: { configurationId },
      create: {
        configurationId,
        teamId,
        accountName,
        accessTokenEncrypted,
        refreshTokenEncrypted,
        tokenExpiresAt,
      },
      update: {
        teamId,
        accountName,
        accessTokenEncrypted,
        ...(refreshTokenEncrypted ? { refreshTokenEncrypted } : {}),
        tokenExpiresAt,
      },
    });

    await this.prisma.project.update({
      where: { id: project.id },
      data: { vercelInstallationId: installation.id },
    });

    return {
      projectId: project.id,
      accountName,
      configurationId,
    };
  }

  private async fetchVercelAccountName(
    accessToken: string,
    teamId?: string | null,
  ): Promise<string> {
    try {
      if (teamId) {
        const res = await fetch(
          `https://api.vercel.com/v2/teams/${encodeURIComponent(teamId)}`,
          {
            headers: { Authorization: `Bearer ${accessToken}` },
          },
        );
        if (res.ok) {
          const team = (await res.json()) as any;
          if (team?.name || team?.slug) {
            return String(team.name || team.slug);
          }
        }
      }

      const userRes = await fetch('https://api.vercel.com/v2/user', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (userRes.ok) {
        const data = (await userRes.json()) as any;
        const u = data?.user || data;
        if (u?.username || u?.name || u?.email) {
          return String(u.username || u.name || u.email);
        }
      }
    } catch {
      // Fallback gracefully
    }
    return teamId ? `Vercel Team (${teamId})` : 'Vercel Account';
  }

  /**
   * Connects a Vercel account using a user-provided Vercel Access Token (fallback when
   * server-side Vercel Integration OAuth app is not configured) and unlocks the project picker.
   */
  async connectVercelWithToken(
    userId: string,
    projectId: string,
    rawToken: string,
  ) {
    const token = rawToken?.trim();
    if (!token) {
      throw new BadRequestException('Vercel access token is required.');
    }

    const project = await this.deploymentsService.resolveOwnedProject(
      userId,
      projectId,
    );
    if (!project) {
      throw new NotFoundException(`Project with ID "${projectId}" not found.`);
    }

    const userRes = await fetch('https://api.vercel.com/v2/user', {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
    });

    if (!userRes.ok) {
      throw new UnauthorizedException(
        `Invalid Vercel access token (HTTP ${userRes.status}).`,
      );
    }

    const userJson = (await userRes.json()) as any;
    const u = userJson?.user || userJson;
    const accountName = String(
      u?.username || u?.name || u?.email || 'Vercel Account',
    );
    const configurationId = `token_${project.id}`;
    const accessTokenEncrypted = encryptWebhookUrl(
      token,
      this.deploymentsService.getEncryptionSecret(),
    );

    const installation = await this.prisma.vercelInstallation.upsert({
      where: { configurationId },
      create: {
        configurationId,
        teamId: null,
        accountName,
        accessTokenEncrypted,
      },
      update: {
        accountName,
        accessTokenEncrypted,
      },
    });

    await this.prisma.project.update({
      where: { id: project.id },
      data: { vercelInstallationId: installation.id },
    });

    return {
      projectId: project.id,
      installation: {
        id: installation.id,
        configurationId: installation.configurationId,
        teamId: installation.teamId,
        accountName: installation.accountName,
      },
    };
  }

  /**
   * Lists Vercel projects accessible to the connected Vercel installation for this TracePulse project.
   */
  async listVercelProjects(
    userId: string,
    projectId: string,
  ): Promise<{ accountName: string; projects: DiscoveredVercelProject[] }> {
    const project = await this.resolveOwnedProjectWithInstallations(
      userId,
      projectId,
    );

    if (!project?.vercelInstallation) {
      throw new BadRequestException(
        'Vercel is not connected for this project yet.',
      );
    }

    const token = decryptWebhookUrl(
      project.vercelInstallation.accessTokenEncrypted,
      this.deploymentsService.getEncryptionSecret(),
    );

    const params = new URLSearchParams({ limit: '50' });
    if (project.vercelInstallation.teamId) {
      params.set('teamId', project.vercelInstallation.teamId);
    }

    const res = await fetch(
      `https://api.vercel.com/v9/projects?${params.toString()}`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
        },
      },
    );

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new BadGatewayException(
        `Failed to fetch Vercel projects (HTTP ${res.status}${text ? `: ${text.slice(0, 120)}` : ''}).`,
      );
    }

    const data = (await res.json()) as { projects?: any[] };
    const items = Array.isArray(data?.projects) ? data.projects : [];

    return {
      accountName: project.vercelInstallation.accountName,
      projects: items.map((p) => ({
        id: String(p.id),
        name: String(p.name),
        framework: p.framework ? String(p.framework) : null,
        url: p.targets?.production?.url
          ? `https://${p.targets.production.url}`
          : p.latestDeployments?.[0]?.url
            ? `https://${p.latestDeployments[0].url}`
            : null,
      })),
    };
  }

  /**
   * Links a picked Vercel project from the dropdown to the TracePulse project and immediately syncs deployments.
   */
  async linkVercelProject(
    userId: string,
    projectId: string,
    vercelProjectId: string,
    vercelProjectName: string,
  ) {
    const project = await this.resolveOwnedProjectWithInstallations(
      userId,
      projectId,
    );

    if (!project?.vercelInstallation) {
      throw new BadRequestException(
        'Connect Vercel first before linking a Vercel project.',
      );
    }

    const connection = await this.upsertInstallationConnection(
      project.id,
      DeployProvider.VERCEL,
      vercelProjectId.trim(),
      vercelProjectName.trim(),
      project.vercelInstallation.accessTokenEncrypted,
    );

    const syncResult = await this.deploymentsService.syncConnection(
      userId,
      connection.id,
    );

    return syncResult;
  }

  async disconnectVercel(userId: string, projectId: string) {
    const project = await this.deploymentsService.resolveOwnedProject(
      userId,
      projectId,
    );
    if (!project) {
      throw new NotFoundException(`Project with ID "${projectId}" not found.`);
    }

    await this.prisma.project.update({
      where: { id: project.id },
      data: { vercelInstallationId: null },
    });

    return { disconnected: true, projectId: project.id };
  }

  /**
   * Connects a Render account to a project using a user's Render API key once,
   * validating the key and unlocking the Render Service dropdown picker.
   */
  async connectRenderAccount(
    userId: string,
    projectId: string,
    rawApiKey: string,
  ) {
    const apiKey = rawApiKey?.trim();
    if (!apiKey) {
      throw new BadRequestException('Render API key is required.');
    }

    const project = await this.deploymentsService.resolveOwnedProject(
      userId,
      projectId,
    );
    if (!project) {
      throw new NotFoundException(`Project with ID "${projectId}" not found.`);
    }

    // Validate key against Render API
    const headers = {
      Authorization: `Bearer ${apiKey}`,
      Accept: 'application/json',
    };

    const ownersRes = await fetch(
      'https://api.render.com/v1/owners?limit=1',
      { headers },
    );

    if (!ownersRes.ok) {
      // Some scoped tokens may only read services; verify /v1/services before failing
      const svcCheck = await fetch(
        'https://api.render.com/v1/services?limit=1',
        { headers },
      );
      if (!svcCheck.ok) {
        throw new UnauthorizedException(
          `Invalid Render API key (HTTP ${ownersRes.status}).`,
        );
      }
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
    const apiTokenEncrypted = encryptWebhookUrl(
      apiKey,
      this.deploymentsService.getEncryptionSecret(),
    );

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

  /**
   * Lists all Render services belonging to the connected Render account for dropdown selection.
   */
  async listRenderServices(
    userId: string,
    projectId: string,
  ): Promise<{ accountName: string; services: DiscoveredRenderService[] }> {
    const project = await this.resolveOwnedProjectWithInstallations(
      userId,
      projectId,
    );

    if (!project?.renderInstallation) {
      throw new BadRequestException(
        'Render is not connected for this project yet.',
      );
    }

    const token = decryptWebhookUrl(
      project.renderInstallation.apiTokenEncrypted,
      this.deploymentsService.getEncryptionSecret(),
    );

    const res = await fetch('https://api.render.com/v1/services?limit=50', {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
    });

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

  /**
   * Links a picked Render service from the dropdown to the TracePulse project and immediately syncs deployments.
   */
  async linkRenderService(
    userId: string,
    projectId: string,
    renderServiceId: string,
    renderServiceName: string,
  ) {
    const project = await this.resolveOwnedProjectWithInstallations(
      userId,
      projectId,
    );

    if (!project?.renderInstallation) {
      throw new BadRequestException(
        'Connect Render first before linking a Render service.',
      );
    }

    const connection = await this.upsertInstallationConnection(
      project.id,
      DeployProvider.RENDER,
      renderServiceId.trim(),
      renderServiceName.trim(),
      project.renderInstallation.apiTokenEncrypted,
    );

    const syncResult = await this.deploymentsService.syncConnection(
      userId,
      connection.id,
    );

    return syncResult;
  }

  async disconnectRender(userId: string, projectId: string) {
    const project = await this.deploymentsService.resolveOwnedProject(
      userId,
      projectId,
    );
    if (!project) {
      throw new NotFoundException(`Project with ID "${projectId}" not found.`);
    }

    await this.prisma.project.update({
      where: { id: project.id },
      data: { renderInstallationId: null },
    });

    return { disconnected: true, projectId: project.id };
  }

  private async upsertInstallationConnection(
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

    const webhookSecretEncrypted = encryptWebhookUrl(
      generateWebhookSecret(),
      this.deploymentsService.getEncryptionSecret(),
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
}
