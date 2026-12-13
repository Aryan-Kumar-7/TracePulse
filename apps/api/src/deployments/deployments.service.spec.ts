import * as crypto from 'crypto';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  BadRequestException,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DeployProvider, DeployStatus } from '@prisma/client';
import { DeploymentsService } from './deployments.service';
import { hashApiKey } from '../auth/api-key.util';
import { decryptWebhookUrl } from '../notifications/webhook-crypto.util';

describe('DeploymentsService', () => {
  let service: DeploymentsService;
  let mockPrisma: any;
  let configService: ConfigService;
  const originalFetch = global.fetch;

  const project1 = {
    id: 'proj-1',
    name: 'Acme Core',
    slug: 'acme-core',
    ownerId: 'user-1',
  };

  beforeEach(() => {
    mockPrisma = {
      project: {
        findUnique: vi.fn().mockResolvedValue(project1),
        findFirst: vi.fn().mockResolvedValue(project1),
      },
      deployConnection: {
        findMany: vi.fn().mockResolvedValue([]),
        findUnique: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
      },
      deployment: {
        findMany: vi.fn().mockResolvedValue([]),
        upsert: vi.fn(),
      },
      apiKey: {
        findUnique: vi.fn(),
        update: vi.fn().mockResolvedValue({}),
      },
    };

    configService = new ConfigService({
      NOTIFICATION_ENCRYPTION_KEY: 'test-encryption-secret-key',
    });
    service = new DeploymentsService(mockPrisma, configService);
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('encrypts webhook secret and API token per-project on creation and masks tokens in listConnections', async () => {
    let savedData: any;
    mockPrisma.deployConnection.create.mockImplementation(async ({ data }: any) => {
      savedData = data;
      return {
        id: 'conn-1',
        ...data,
        lastWebhookAt: null,
        lastSyncedAt: null,
        lastError: null,
        createdAt: new Date('2026-12-12T10:00:00.000Z'),
        updatedAt: new Date('2026-12-12T10:00:00.000Z'),
      };
    });

    const created = await service.createConnection('user-1', {
      projectId: 'proj-1',
      provider: DeployProvider.RENDER,
      displayName: 'acme-api',
      externalServiceId: 'srv-abc123',
      apiToken: 'rnd_super_secret_token_9999',
    });

    expect(created.webhookSecret).toMatch(/^tp_whsec_/);
    expect(savedData.webhookSecretEncrypted).toMatch(/^enc:v1:/);
    expect(savedData.apiTokenEncrypted).toMatch(/^enc:v1:/);
    expect(savedData.apiTokenEncrypted).not.toContain('rnd_super_secret');
    expect(
      decryptWebhookUrl(
        savedData.webhookSecretEncrypted,
        service.getEncryptionSecret(),
      ),
    ).toBe(created.webhookSecret);
    expect(created.connection.hasApiToken).toBe(true);
    expect(created.connection.apiTokenMasked).toBe('rnd_su••••9999');
    expect(created.connection.webhookUrl).toContain(
      `/v1/webhooks/deployments/render/${created.connection.webhookPublicId}`,
    );
  });

  it('enforces project ownership across all multi-tenant connection & deployment operations', async () => {
    mockPrisma.project.findUnique.mockResolvedValue({
      id: 'proj-other',
      name: 'Other',
      slug: 'other',
      ownerId: 'user-2',
    });

    await expect(
      service.listDeployments('user-1', { projectId: 'proj-other' }),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      service.listConnections('user-1', 'proj-other'),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      service.createConnection('user-1', {
        projectId: 'proj-other',
        provider: DeployProvider.VERCEL,
        displayName: 'web',
      }),
    ).rejects.toThrow(ForbiddenException);

    mockPrisma.deployConnection.findUnique.mockResolvedValue({
      id: 'conn-other',
      projectId: 'proj-other',
      project: { id: 'proj-other', name: 'Other', slug: 'other', ownerId: 'user-2' },
    });

    await expect(
      service.revealConnectionSecret('user-1', 'conn-other'),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      service.rotateConnectionSecret('user-1', 'conn-other'),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      service.syncConnection('user-1', 'conn-other'),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      service.testConnection('user-1', 'conn-other'),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      service.deleteConnection('user-1', 'conn-other'),
    ).rejects.toThrow(ForbiddenException);
  });

  it('verifies Vercel webhook signature and upserts deployment idempotently', async () => {
    const plainSecret = 'tp_whsec_vercel_abc';
    const conn = {
      id: 'conn-v1',
      projectId: 'proj-1',
      provider: DeployProvider.VERCEL,
      displayName: 'tracepulse-web',
      webhookPublicId: 'wh_vercel_1',
      webhookSecretEncrypted: '',
      apiTokenEncrypted: null,
      externalServiceId: 'prj_123',
      isEnabled: true,
      lastWebhookAt: null,
      lastSyncedAt: null,
      lastError: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    // Encrypt using service secret
    const { encryptWebhookUrl } = await import(
      '../notifications/webhook-crypto.util'
    );
    conn.webhookSecretEncrypted = encryptWebhookUrl(
      plainSecret,
      service.getEncryptionSecret(),
    );

    mockPrisma.deployConnection.findUnique.mockResolvedValue(conn);
    mockPrisma.deployConnection.update.mockResolvedValue(conn);
    mockPrisma.deployment.upsert.mockImplementation(async ({ create }: any) => ({
      id: 'dep-db-1',
      ...create,
      createdAt: new Date(),
    }));

    const payload = {
      type: 'deployment.succeeded',
      payload: {
        target: 'production',
        deployment: {
          id: 'dpl_112233',
          name: 'tracepulse-web',
          url: 'tracepulse-web.vercel.app',
          meta: {
            githubCommitSha: 'deadbeef1234',
            githubCommitMessage: 'release: v2',
            githubCommitAuthorName: 'aryan',
            githubCommitRef: 'main',
          },
        },
      },
    };
    const rawBody = Buffer.from(JSON.stringify(payload));
    const validSig = crypto
      .createHmac('sha1', plainSecret)
      .update(rawBody)
      .digest('hex');

    await expect(
      service.handleVercelWebhook('wh_vercel_1', rawBody, payload, 'bad-sig'),
    ).rejects.toThrow(UnauthorizedException);

    const res = await service.handleVercelWebhook(
      'wh_vercel_1',
      rawBody,
      payload,
      validSig,
    );

    expect(res.received).toBe(true);
    expect(res.deployment.externalDeployId).toBe('dpl_112233');
    expect(res.deployment.status).toBe(DeployStatus.READY);
    expect(mockPrisma.deployment.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          projectId_provider_externalDeployId: {
            projectId: 'proj-1',
            provider: DeployProvider.VERCEL,
            externalDeployId: 'dpl_112233',
          },
        },
      }),
    );
  });

  it('authenticates generic /v1/deployments/ingest strictly via tp_live_ API key', async () => {
    await expect(
      service.ingestGenericDeployment(undefined, {
        externalDeployId: 'ci-1',
        serviceName: 'api',
      }),
    ).rejects.toThrow(UnauthorizedException);

    const rawKey = 'tp_live_testkey123';
    mockPrisma.apiKey.findUnique.mockResolvedValue({
      id: 'key-1',
      projectId: 'proj-1',
    });
    mockPrisma.deployment.upsert.mockImplementation(async ({ create }: any) => ({
      id: 'dep-ci-1',
      ...create,
      createdAt: new Date(),
    }));

    const res = await service.ingestGenericDeployment(rawKey, {
      externalDeployId: 'gh-run-42',
      serviceName: 'checkout-service',
      environment: 'production',
      status: DeployStatus.READY,
      commitSha: 'abc1234',
      branch: 'main',
    });

    expect(mockPrisma.apiKey.findUnique).toHaveBeenCalledWith({
      where: { keyHash: hashApiKey(rawKey) },
      select: { id: true, projectId: true, rateLimit: true },
    });
    expect(res.projectId).toBe('proj-1');
    expect(res.externalDeployId).toBe('gh-run-42');

    const xssRes = await service.ingestGenericDeployment(rawKey, {
      externalDeployId: 'gh-run-43',
      serviceName: 'checkout-service',
      deployUrl: 'javascript:alert(1)',
    });
    expect(xssRes.deployUrl).toBeNull();
  });

  it('syncs deployments from Render API using encrypted per-project token', async () => {
    const { encryptWebhookUrl } = await import(
      '../notifications/webhook-crypto.util'
    );
    const conn = {
      id: 'conn-r1',
      projectId: 'proj-1',
      provider: DeployProvider.RENDER,
      displayName: 'tracepulse-api',
      webhookPublicId: 'wh_render_1',
      webhookSecretEncrypted: encryptWebhookUrl(
        'sec',
        service.getEncryptionSecret(),
      ),
      apiTokenEncrypted: encryptWebhookUrl(
        'rnd_per_user_token',
        service.getEncryptionSecret(),
      ),
      externalServiceId: 'srv-render-1',
      isEnabled: true,
      lastWebhookAt: null,
      lastSyncedAt: null,
      lastError: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      project: project1,
    };

    mockPrisma.deployConnection.findUnique.mockResolvedValue(conn);
    mockPrisma.deployConnection.update.mockResolvedValue({
      ...conn,
      lastSyncedAt: new Date(),
    });
    mockPrisma.deployment.upsert.mockImplementation(async ({ create }: any) => ({
      id: `db-${create.externalDeployId}`,
      ...create,
      createdAt: new Date(),
    }));

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          service: {
            name: 'tracepulse-api',
            serviceDetails: { url: 'https://tracepulse-api.onrender.com' },
          },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => [
          {
            deploy: {
              id: 'dep-rnd-100',
              status: 'live',
              finishedAt: '2026-12-12T11:00:00.000Z',
              commit: {
                id: '99887766',
                message: 'perf: optimize clickhouse batch',
              },
            },
          },
        ],
      });
    global.fetch = fetchMock as any;

    const synced = await service.syncConnection('user-1', 'conn-r1');

    expect(synced.syncedCount).toBe(1);
    expect(synced.deployments[0].externalDeployId).toBe('dep-rnd-100');
    expect(synced.deployments[0].status).toBe(DeployStatus.READY);
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.render.com/v1/services/srv-render-1/deploys?limit=20',
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: 'Bearer rnd_per_user_token',
        }),
      }),
    );
  });

  it('throws BadRequestException when syncing without a configured API token', async () => {
    mockPrisma.deployConnection.findUnique.mockResolvedValue({
      id: 'conn-notok',
      projectId: 'proj-1',
      provider: DeployProvider.VERCEL,
      displayName: 'web',
      apiTokenEncrypted: null,
      project: project1,
    });

    await expect(
      service.syncConnection('user-1', 'conn-notok'),
    ).rejects.toThrow(BadRequestException);
  });

  it('syncAllEnabledConnections polls enabled Render/Vercel connections with encrypted tokens and isolates per-tenant errors', async () => {
    const { encryptWebhookUrl } = await import(
      '../notifications/webhook-crypto.util'
    );
    const encSecret = service.getEncryptionSecret();

    const connA = {
      id: 'conn-a',
      projectId: 'proj-a',
      provider: DeployProvider.VERCEL,
      displayName: 'tenant-a-web',
      webhookPublicId: 'wh_a',
      webhookSecretEncrypted: encryptWebhookUrl('sec-a', encSecret),
      apiTokenEncrypted: encryptWebhookUrl('vercel_tok_a', encSecret),
      externalServiceId: 'prj_a',
      isEnabled: true,
      lastWebhookAt: null,
      lastSyncedAt: null,
      lastError: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const connB = {
      id: 'conn-b',
      projectId: 'proj-b',
      provider: DeployProvider.VERCEL,
      displayName: 'tenant-b-web',
      webhookPublicId: 'wh_b',
      webhookSecretEncrypted: encryptWebhookUrl('sec-b', encSecret),
      apiTokenEncrypted: encryptWebhookUrl('vercel_tok_b', encSecret),
      externalServiceId: 'prj_b',
      isEnabled: true,
      lastWebhookAt: null,
      lastSyncedAt: null,
      lastError: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const connRenderNoService = {
      id: 'conn-r-nosvc',
      projectId: 'proj-c',
      provider: DeployProvider.RENDER,
      displayName: 'render-missing-svc',
      webhookPublicId: 'wh_c',
      webhookSecretEncrypted: encryptWebhookUrl('sec-c', encSecret),
      apiTokenEncrypted: encryptWebhookUrl('rnd_tok_c', encSecret),
      externalServiceId: null,
      isEnabled: true,
    };

    mockPrisma.deployConnection.findMany.mockResolvedValue([
      connA,
      connRenderNoService,
      connB,
    ]);
    mockPrisma.deployConnection.update.mockResolvedValue({});
    mockPrisma.deployment.upsert.mockImplementation(async ({ create }: any) => ({
      id: `db-${create.externalDeployId}`,
      ...create,
      createdAt: new Date(),
    }));

    const fetchMock = vi
      .fn()
      // Tenant A fails with 401
      .mockResolvedValueOnce({
        ok: false,
        status: 401,
        text: async () => 'Invalid token',
      })
      // Tenant B succeeds
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          deployments: [
            {
              uid: 'dpl_tenant_b_1',
              name: 'tenant-b-web',
              target: 'production',
              readyState: 'READY',
              url: 'tenant-b.vercel.app',
              created: 1765500000000,
            },
          ],
        }),
      });
    global.fetch = fetchMock as any;

    const result = await service.syncAllEnabledConnections();

    expect(mockPrisma.deployConnection.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          isEnabled: true,
          provider: { in: [DeployProvider.RENDER, DeployProvider.VERCEL] },
          apiTokenEncrypted: { not: null },
        },
      }),
    );
    expect(result).toEqual({
      processed: 2,
      syncedTotal: 1,
      failures: 1,
    });
    expect(mockPrisma.deployConnection.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'conn-a' },
        data: expect.objectContaining({
          lastError: expect.stringContaining('Vercel API returned HTTP 401'),
        }),
      }),
    );
    expect(mockPrisma.deployment.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          projectId_provider_externalDeployId: {
            projectId: 'proj-b',
            provider: DeployProvider.VERCEL,
            externalDeployId: 'dpl_tenant_b_1',
          },
        },
      }),
    );
  });

  it('prevents overlapping background sync runs via reentrancy lock', async () => {
    let resolveFindMany!: (val: any[]) => void;
    mockPrisma.deployConnection.findMany.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveFindMany = resolve;
        }),
    );

    const firstRun = service.syncAllEnabledConnections();
    const secondRun = await service.syncAllEnabledConnections();

    expect(secondRun).toEqual({
      processed: 0,
      syncedTotal: 0,
      failures: 0,
      skipped: true,
    });

    resolveFindMany([]);
    const firstResult = await firstRun;
    expect(firstResult).toEqual({ processed: 0, syncedTotal: 0, failures: 0 });
  });
});
