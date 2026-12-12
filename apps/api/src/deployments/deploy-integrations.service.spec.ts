import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { DeployProvider } from '@prisma/client';
import { DeployIntegrationsService } from './deploy-integrations.service';
import { DeployIntegrationsController } from './deploy-integrations.controller';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';

describe('DeployIntegrationsService & DeployIntegrationsController', () => {
  let service: DeployIntegrationsService;
  let controller: DeployIntegrationsController;
  let mockPrisma: any;
  let mockRedis: any;
  let mockDeploymentsService: any;
  let configService: ConfigService;
  const originalFetch = global.fetch;

  const project1 = {
    id: 'proj-1',
    name: 'Demo Chaos App',
    slug: 'demo-chaos-app',
    ownerId: 'user-1',
    vercelInstallation: null,
    renderInstallation: null,
  };

  beforeEach(() => {
    const redisStore = new Map<string, string>();
    mockRedis = {
      setWithTtl: vi.fn(async (k: string, v: string) => {
        redisStore.set(k, v);
      }),
      getAndDelete: vi.fn(async (k: string) => {
        const val = redisStore.get(k) ?? null;
        redisStore.delete(k);
        return val;
      }),
    };

    mockPrisma = {
      project: {
        findUnique: vi.fn().mockResolvedValue(project1),
        findFirst: vi.fn().mockResolvedValue(project1),
        update: vi.fn().mockResolvedValue(project1),
      },
      vercelInstallation: {
        upsert: vi.fn(),
      },
      renderInstallation: {
        upsert: vi.fn(),
      },
      deployConnection: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn(),
        update: vi.fn(),
      },
    };

    mockDeploymentsService = {
      getEncryptionSecret: vi.fn().mockReturnValue('test-encryption-secret'),
      resolveOwnedProject: vi.fn().mockResolvedValue(project1),
      listConnections: vi.fn().mockResolvedValue([]),
      syncConnection: vi.fn().mockResolvedValue({
        connection: { id: 'conn-1' },
        syncedCount: 2,
        deployments: [],
      }),
    };

    configService = new ConfigService({
      VERCEL_CLIENT_ID: 'v_client_123',
      VERCEL_CLIENT_SECRET: 'v_secret_456',
      VERCEL_INTEGRATION_SLUG: 'tracepulse',
      VERCEL_REDIRECT_URI:
        'http://localhost:4000/v1/integrations/deployments/vercel/oauth/callback',
      'auth.jwtSecret': 'test-jwt-secret-32-chars-minimum-1234',
      'auth.frontendUrl': 'http://localhost:3000',
      NOTIFICATION_ENCRYPTION_KEY: 'test-encryption-secret',
    });

    service = new DeployIntegrationsService(
      mockPrisma,
      mockRedis,
      configService,
      mockDeploymentsService,
    );
    controller = new DeployIntegrationsController(service);
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('protects authenticated routes with JwtAuthGuard and leaves OAuth callback public for signed-state auth', () => {
    const protectedMethods: Array<keyof DeployIntegrationsController> = [
      'getStatus',
      'getVercelOAuthUrl',
      'connectVercelWithToken',
      'listVercelProjects',
      'linkVercelProject',
      'disconnectVercel',
      'connectRender',
      'listRenderServices',
      'linkRenderService',
      'disconnectRender',
    ];

    for (const method of protectedMethods) {
      const guards = Reflect.getMetadata(
        GUARDS_METADATA,
        DeployIntegrationsController.prototype[method],
      );
      expect(guards).toContain(JwtAuthGuard);
    }

    const callbackGuards = Reflect.getMetadata(
      GUARDS_METADATA,
      DeployIntegrationsController.prototype.handleVercelOAuthCallback,
    );
    expect(callbackGuards).toBeUndefined();
  });

  it('creates signed Vercel OAuth authorize URL and exchanges callback code for encrypted installation', async () => {
    const url = await service.createVercelAuthorizeUrl('user-1', 'proj-1');
    expect(url).toContain('https://vercel.com/integrations/tracepulse/new?state=');

    const parsed = new URL(url);
    const state = parsed.searchParams.get('state')!;
    expect(state).toContain('.');

    global.fetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          access_token: 'vercel_oauth_tok_abc',
          team_id: 'team_xyz',
          installation_id: 'icfg_999',
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ name: 'Acme Team', slug: 'acme' }),
      }) as any;

    mockPrisma.vercelInstallation.upsert.mockResolvedValue({
      id: 'vinst-1',
      configurationId: 'icfg_999',
      teamId: 'team_xyz',
      accountName: 'Acme Team',
    });

    const result = await service.handleVercelOAuthCallback(
      'auth_code_123',
      state,
      'icfg_999',
      'team_xyz',
    );

    expect(result).toEqual({
      projectId: 'proj-1',
      accountName: 'Acme Team',
      configurationId: 'icfg_999',
    });
    expect(mockPrisma.vercelInstallation.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { configurationId: 'icfg_999' },
        create: expect.objectContaining({
          accountName: 'Acme Team',
          accessTokenEncrypted: expect.stringMatching(/^enc:v1:/),
        }),
      }),
    );
    expect(mockPrisma.project.update).toHaveBeenCalledWith({
      where: { id: 'proj-1' },
      data: { vercelInstallationId: 'vinst-1' },
    });

    // Reusing the same state fails closed
    await expect(
      service.handleVercelOAuthCallback('auth_code_123', state),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('discovers Render services after account connect and links selected service into DeployConnection', async () => {
    const { encryptWebhookUrl } = await import(
      '../notifications/webhook-crypto.util'
    );
    const encryptedRenderKey = encryptWebhookUrl(
      'rnd_user_key_123',
      'test-encryption-secret',
    );

    global.fetch = vi
      .fn()
      // /v1/owners
      .mockResolvedValueOnce({
        ok: true,
        json: async () => [{ owner: { id: 'own-1', name: 'Aryan Studio' } }],
      })
      // /v1/services
      .mockResolvedValueOnce({
        ok: true,
        json: async () => [
          {
            service: {
              id: 'srv-api-1',
              name: 'tracepulse-api',
              type: 'web_service',
              branch: 'main',
              serviceDetails: { url: 'https://tracepulse-api.onrender.com' },
            },
          },
        ],
      }) as any;

    mockPrisma.renderInstallation.upsert.mockResolvedValue({
      id: 'rinst-1',
      ownerId: 'proj-1:own-1',
      accountName: 'Aryan Studio',
      apiTokenEncrypted: encryptedRenderKey,
    });

    const connected = await service.connectRenderAccount(
      'user-1',
      'proj-1',
      'rnd_user_key_123',
    );
    expect(connected.installation.accountName).toBe('Aryan Studio');

    mockPrisma.project.findUnique.mockResolvedValue({
      ...project1,
      renderInstallation: {
        id: 'rinst-1',
        ownerId: 'proj-1:own-1',
        accountName: 'Aryan Studio',
        apiTokenEncrypted: encryptedRenderKey,
      },
    });

    const listed = await service.listRenderServices('user-1', 'proj-1');
    expect(listed.services).toEqual([
      {
        id: 'srv-api-1',
        name: 'tracepulse-api',
        type: 'web_service',
        branch: 'main',
        url: 'https://tracepulse-api.onrender.com',
      },
    ]);

    mockPrisma.deployConnection.create.mockResolvedValue({
      id: 'conn-new-1',
      projectId: 'proj-1',
      provider: DeployProvider.RENDER,
      displayName: 'tracepulse-api',
      externalServiceId: 'srv-api-1',
    });

    const linked = await service.linkRenderService(
      'user-1',
      'proj-1',
      'srv-api-1',
      'tracepulse-api',
    );
    expect(mockPrisma.deployConnection.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          projectId: 'proj-1',
          provider: DeployProvider.RENDER,
          externalServiceId: 'srv-api-1',
          displayName: 'tracepulse-api',
        }),
      }),
    );
    expect(mockDeploymentsService.syncConnection).toHaveBeenCalledWith(
      'user-1',
      'conn-new-1',
    );
    expect(linked.syncedCount).toBe(2);
  });

  it('rejects cross-tenant project access in listVercelProjects', async () => {
    mockPrisma.project.findUnique.mockResolvedValueOnce({
      id: 'proj-other',
      ownerId: 'user-2',
    });

    await expect(
      service.listVercelProjects('user-1', 'proj-other'),
    ).rejects.toThrow(ForbiddenException);
  });

  it('supports lightweight Vercel App OAuth (no slug) using PKCE and /login/oauth/token', async () => {
    const appConfig = new ConfigService({
      VERCEL_CLIENT_ID: 'cl_vercel_app_123',
      VERCEL_CLIENT_SECRET: 'cs_vercel_app_456',
      VERCEL_REDIRECT_URI:
        'http://localhost:4000/v1/integrations/deployments/vercel/oauth/callback',
      'auth.jwtSecret': 'test-jwt-secret-32-chars-minimum-1234',
      'auth.frontendUrl': 'http://localhost:3000',
      NOTIFICATION_ENCRYPTION_KEY: 'test-encryption-secret',
    });

    const appService = new DeployIntegrationsService(
      mockPrisma,
      mockRedis,
      appConfig,
      mockDeploymentsService,
    );

    const url = await appService.createVercelAuthorizeUrl('user-1', 'proj-1');
    const parsed = new URL(url);
    expect(parsed.origin + parsed.pathname).toBe(
      'https://vercel.com/oauth/authorize',
    );
    expect(parsed.searchParams.get('client_id')).toBe('cl_vercel_app_123');
    expect(parsed.searchParams.get('response_type')).toBe('code');
    expect(parsed.searchParams.get('code_challenge_method')).toBe('S256');
    expect(parsed.searchParams.get('scope')).toContain('offline_access');

    const state = parsed.searchParams.get('state')!;

    global.fetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          access_token: 'vercel_oidc_tok_1',
          refresh_token: 'vercel_refresh_tok_1',
          expires_in: 3600,
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ user: { username: 'aryan-dev' } }),
      }) as any;

    mockPrisma.vercelInstallation.upsert.mockResolvedValue({
      id: 'vinst-app-1',
      configurationId: 'oauth_proj-1',
      accountName: 'aryan-dev',
    });

    const callbackRes = await appService.handleVercelOAuthCallback(
      'oidc_code_99',
      state,
    );

    expect(callbackRes).toEqual({
      projectId: 'proj-1',
      accountName: 'aryan-dev',
      configurationId: 'oauth_proj-1',
    });

    const [tokenUrl, tokenReq] = (global.fetch as any).mock.calls[0];
    expect(tokenUrl).toBe('https://api.vercel.com/login/oauth/token');
    expect(tokenReq.body).toContain('grant_type=authorization_code');
    expect(tokenReq.body).toContain('code_verifier=');

    expect(mockPrisma.vercelInstallation.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          refreshTokenEncrypted: expect.stringMatching(/^enc:v1:/),
        }),
      }),
    );
  });
});
