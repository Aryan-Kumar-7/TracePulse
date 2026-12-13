import {
  BadGatewayException,
  BadRequestException,
  Injectable,
  NotFoundException,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DeployProvider } from '@prisma/client';
import { DiscoveredVercelProject } from '@tracepulse/shared';
import * as crypto from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { CryptoService } from '../common/crypto.service';
import { ProjectAuthorizationService } from '../common/project-authorization.service';
import { DeploymentsService } from './deployments.service';
import { DeployConnectionsService } from './deploy-connections.service';
import { DeployIngestionService } from './deploy-ingestion.service';
import { DeployProviderRegistry } from './providers/deploy-provider.registry';

const VERCEL_OAUTH_STATE_PREFIX = 'vercel:oauth:state:';
const VERCEL_OAUTH_STATE_TTL_SECONDS = 600;
const API_TIMEOUT_MS = 10_000;

/**
 * Handles Vercel OAuth 2.0 + PKCE installation, personal-token fallback,
 * project discovery, and project linking.
 */
@Injectable()
export class VercelIntegrationService {
  private readonly cryptoService: CryptoService;
  private readonly projectAuth: ProjectAuthorizationService;
  private readonly connectionsService: DeployConnectionsService;

  constructor(
    private readonly prisma: PrismaService,
    private readonly redisService: RedisService,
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

  private getClientId(): string | undefined {
    return (
      this.configService?.get<string>('VERCEL_CLIENT_ID')?.trim() ||
      process.env.VERCEL_CLIENT_ID?.trim() ||
      undefined
    );
  }

  private getClientSecret(): string | undefined {
    return (
      this.configService?.get<string>('VERCEL_CLIENT_SECRET')?.trim() ||
      process.env.VERCEL_CLIENT_SECRET?.trim() ||
      undefined
    );
  }

  private getIntegrationSlug(): string | undefined {
    return (
      this.configService?.get<string>('VERCEL_INTEGRATION_SLUG')?.trim() ||
      process.env.VERCEL_INTEGRATION_SLUG?.trim() ||
      undefined
    );
  }

  private getRedirectUri(): string {
    return (
      this.configService?.get<string>('VERCEL_REDIRECT_URI')?.trim() ||
      process.env.VERCEL_REDIRECT_URI?.trim() ||
      'http://localhost:4000/v1/integrations/deployments/vercel/oauth/callback'
    );
  }

  isOAuthConfigured(): boolean {
    return Boolean(this.getClientId() && this.getClientSecret());
  }

  async createAuthorizeUrl(userId: string, projectId?: string): Promise<string> {
    if (!this.isOAuthConfigured()) {
      throw new BadRequestException(
        'Vercel 1-Click OAuth is not configured on this server (missing VERCEL_CLIENT_ID / VERCEL_CLIENT_SECRET).',
      );
    }

    const project = await this.projectAuth.resolveOwnedProject(
      userId,
      projectId,
      {
        forbiddenMessage:
          'You do not have permission to manage integrations for this project.',
      },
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

    const state = `${nonce}.${this.cryptoService.signNonce(nonce)}`;
    const slug = this.getIntegrationSlug();

    if (slug) {
      const params = new URLSearchParams({ state });
      return `https://vercel.com/integrations/${encodeURIComponent(slug)}/new?${params.toString()}`;
    }

    const params = new URLSearchParams({
      client_id: this.getClientId()!,
      redirect_uri: this.getRedirectUri(),
      response_type: 'code',
      scope: 'openid email profile offline_access',
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
      state,
    });
    return `https://vercel.com/oauth/authorize?${params.toString()}`;
  }

  async handleOAuthCallback(
    code: string,
    state: string,
    configurationIdParam?: string,
    teamIdParam?: string,
  ): Promise<{
    projectId: string;
    accountName: string;
    configurationId: string;
  }> {
    if (!this.isOAuthConfigured()) {
      throw new BadRequestException(
        'Vercel 1-Click OAuth is not configured on this server.',
      );
    }

    if (!code || !state) {
      throw new BadRequestException(
        'Missing Vercel OAuth code or state parameter.',
      );
    }

    const nonce = this.cryptoService.verifySignedState(state, 'Vercel');
    const storedRaw = await this.redisService.getAndDelete(
      `${VERCEL_OAUTH_STATE_PREFIX}${nonce}`,
    );

    if (!storedRaw) {
      throw new UnauthorizedException(
        'Vercel OAuth session expired or already used. Please try connecting again.',
      );
    }

    let parsedState: {
      userId: string;
      projectId: string;
      codeVerifier?: string;
    };
    try {
      parsedState = JSON.parse(storedRaw);
    } catch {
      throw new UnauthorizedException('Corrupted Vercel OAuth state payload.');
    }

    const project = await this.projectAuth.verifyProjectOwnership(
      parsedState.projectId,
      parsedState.userId,
      'You do not have permission to link Vercel to this project.',
    );

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), API_TIMEOUT_MS);
    const isMarketplaceIntegration = Boolean(this.getIntegrationSlug());

    let tokenData: any;
    try {
      const tokenEndpoint = isMarketplaceIntegration
        ? 'https://api.vercel.com/v2/oauth/access_token'
        : 'https://api.vercel.com/login/oauth/token';

      const bodyParams = new URLSearchParams({
        client_id: this.getClientId()!,
        client_secret: this.getClientSecret()!,
        code,
        redirect_uri: this.getRedirectUri(),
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

    const accountName = await this.fetchAccountName(accessToken, teamId);
    const accessTokenEncrypted = this.cryptoService.encrypt(accessToken);
    const refreshTokenEncrypted = refreshToken
      ? this.cryptoService.encrypt(refreshToken)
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

  private async fetchAccountName(
    accessToken: string,
    teamId?: string | null,
  ): Promise<string> {
    try {
      if (teamId) {
        const res = await fetch(
          `https://api.vercel.com/v2/teams/${encodeURIComponent(teamId)}`,
          {
            headers: { Authorization: `Bearer ${accessToken}` },
            signal: AbortSignal.timeout(API_TIMEOUT_MS),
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
        signal: AbortSignal.timeout(API_TIMEOUT_MS),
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

  async connectWithToken(
    userId: string,
    projectId: string,
    rawToken: string,
  ) {
    const token = rawToken?.trim();
    if (!token) {
      throw new BadRequestException('Vercel access token is required.');
    }

    const project = await this.projectAuth.verifyProjectOwnership(
      projectId,
      userId,
      'You do not have permission to manage integrations for this project.',
    );

    let userRes: Response;
    try {
      userRes = await fetch('https://api.vercel.com/v2/user', {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(API_TIMEOUT_MS),
      });
    } catch {
      throw new BadGatewayException(
        'Timed out or failed to reach Vercel API while verifying token.',
      );
    }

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
    const accessTokenEncrypted = this.cryptoService.encrypt(token);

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

  async listProjects(
    userId: string,
    projectId: string,
  ): Promise<{ accountName: string; projects: DiscoveredVercelProject[] }> {
    const project = await this.projectAuth.resolveOwnedProject(
      userId,
      projectId,
      {
        include: { vercelInstallation: true },
        forbiddenMessage:
          'You do not have permission to manage integrations for this project.',
      },
    );

    if (!project?.vercelInstallation) {
      throw new BadRequestException(
        'Vercel is not connected for this project yet.',
      );
    }

    const token = this.cryptoService.decrypt(
      project.vercelInstallation.accessTokenEncrypted,
    );

    const params = new URLSearchParams({ limit: '50' });
    if (project.vercelInstallation.teamId) {
      params.set('teamId', project.vercelInstallation.teamId);
    }

    let res: Response;
    try {
      res = await fetch(
        `https://api.vercel.com/v9/projects?${params.toString()}`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/json',
          },
          signal: AbortSignal.timeout(API_TIMEOUT_MS),
        },
      );
    } catch {
      throw new BadGatewayException(
        'Timed out or failed to reach Vercel API while listing projects.',
      );
    }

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

  async linkProject(
    userId: string,
    projectId: string,
    vercelProjectId: string,
    vercelProjectName: string,
  ) {
    const project = await this.projectAuth.resolveOwnedProject(
      userId,
      projectId,
      {
        include: { vercelInstallation: true },
        forbiddenMessage:
          'You do not have permission to manage integrations for this project.',
      },
    );

    if (!project?.vercelInstallation) {
      throw new BadRequestException(
        'Connect Vercel first before linking a Vercel project.',
      );
    }

    const connection = await this.connectionsService.upsertInstallationConnection(
      project.id,
      DeployProvider.VERCEL,
      vercelProjectId.trim(),
      vercelProjectName.trim(),
      project.vercelInstallation.accessTokenEncrypted,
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
      data: { vercelInstallationId: null },
    });

    return { disconnected: true, projectId: project.id };
  }
}
