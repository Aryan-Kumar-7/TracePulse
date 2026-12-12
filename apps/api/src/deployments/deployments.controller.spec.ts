import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { DeployProvider } from '@prisma/client';
import { DeploymentsController } from './deployments.controller';
import { DeployWebhooksController } from './deploy-webhooks.controller';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';

describe('DeploymentsController & DeployWebhooksController', () => {
  let controller: DeploymentsController;
  let webhooksController: DeployWebhooksController;
  let mockService: any;
  const user1 = { id: 'user-1', email: 'alice@example.com' };

  beforeEach(() => {
    mockService = {
      ingestGenericDeployment: vi.fn().mockResolvedValue({ id: 'dep-1' }),
      listDeployments: vi.fn().mockResolvedValue([]),
      listConnections: vi.fn().mockResolvedValue([]),
      createConnection: vi.fn().mockResolvedValue({}),
      updateConnection: vi.fn().mockResolvedValue({}),
      revealConnectionSecret: vi.fn().mockResolvedValue({}),
      rotateConnectionSecret: vi.fn().mockResolvedValue({}),
      syncConnection: vi.fn().mockResolvedValue({}),
      testConnection: vi.fn().mockResolvedValue({}),
      deleteConnection: vi.fn().mockResolvedValue({ deleted: true }),
      handleVercelWebhook: vi.fn().mockResolvedValue({ received: true }),
      handleRenderWebhook: vi.fn().mockResolvedValue({ received: true }),
    };

    controller = new DeploymentsController(mockService);
    webhooksController = new DeployWebhooksController(mockService);
  });

  it('protects all authenticated management endpoints with JwtAuthGuard and leaves ingest public for API key auth', () => {
    const protectedMethods: Array<keyof DeploymentsController> = [
      'listDeployments',
      'listConnections',
      'createConnection',
      'updateConnection',
      'revealSecret',
      'rotateSecret',
      'syncConnection',
      'testConnection',
      'deleteConnection',
    ];

    for (const method of protectedMethods) {
      const guards = Reflect.getMetadata(
        GUARDS_METADATA,
        DeploymentsController.prototype[method],
      );
      expect(guards).toContain(JwtAuthGuard);
    }

    const ingestGuards = Reflect.getMetadata(
      GUARDS_METADATA,
      DeploymentsController.prototype.ingestDeployment,
    );
    expect(ingestGuards).toBeUndefined();
  });

  it('propagates ForbiddenException when accessing another tenant project or connection', async () => {
    mockService.listDeployments.mockRejectedValueOnce(
      new ForbiddenException('Forbidden'),
    );

    await expect(
      controller.listDeployments(user1, 'proj-other'),
    ).rejects.toThrow(ForbiddenException);
  });

  it('forwards rawBody buffer and signatures cleanly to webhook handlers', async () => {
    const rawBuf = Buffer.from('{"type":"deployment.succeeded"}');
    await webhooksController.receiveVercelWebhook(
      'wh_1',
      { rawBody: rawBuf } as any,
      { type: 'deployment.succeeded' },
      'abc123',
    );
    expect(mockService.handleVercelWebhook).toHaveBeenCalledWith(
      'wh_1',
      rawBuf,
      { type: 'deployment.succeeded' },
      'abc123',
    );

    await webhooksController.receiveRenderWebhook(
      'wh_2',
      { rawBody: rawBuf } as any,
      { type: 'deploy_live' },
      'v1,sig',
      undefined,
      'hex-sig',
      'msg_1',
      '1765500000',
    );
    expect(mockService.handleRenderWebhook).toHaveBeenCalledWith(
      'wh_2',
      rawBuf,
      { type: 'deploy_live' },
      {
        webhookSignature: 'v1,sig',
        renderSignature: 'hex-sig',
        webhookId: 'msg_1',
        webhookTimestamp: '1765500000',
      },
    );
  });

  it('delegates createConnection to service with authenticated user id', async () => {
    await controller.createConnection(user1, {
      projectId: 'proj-1',
      provider: DeployProvider.VERCEL,
      displayName: 'web',
    });

    expect(mockService.createConnection).toHaveBeenCalledWith('user-1', {
      projectId: 'proj-1',
      provider: DeployProvider.VERCEL,
      displayName: 'web',
    });
  });
});
