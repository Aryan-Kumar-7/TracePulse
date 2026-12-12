import { describe, it, expect } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { DeployProvider } from '@prisma/client';
import * as crypto from 'crypto';
import { DeployProviderRegistry } from './deploy-provider.registry';
import { RenderDeployAdapter } from './render-deploy.adapter';
import { VercelDeployAdapter } from './vercel-deploy.adapter';
import { CustomDeployAdapter } from './custom-deploy.adapter';

describe('DeployProviderRegistry & Adapters', () => {
  function setupRegistry() {
    const registry = new DeployProviderRegistry();
    const render = new RenderDeployAdapter(registry);
    const vercel = new VercelDeployAdapter(
      {} as any,
      new ConfigService({}),
      registry,
    );
    const custom = new CustomDeployAdapter(registry);

    render.onModuleInit();
    vercel.onModuleInit();
    custom.onModuleInit();

    return { registry, render, vercel, custom };
  }

  it('registers adapters and exposes only syncable providers for background polling', () => {
    const { registry } = setupRegistry();

    expect(registry.getSyncableProviders()).toEqual([
      DeployProvider.RENDER,
      DeployProvider.VERCEL,
    ]);
    expect(registry.getOrThrow(DeployProvider.CUSTOM).supportsApiSync).toBe(
      false,
    );
  });

  it('builds provider-specific webhook URLs and simulated deployments polymorphically', () => {
    const { registry } = setupRegistry();
    const now = new Date('2026-12-12T10:00:00.000Z');
    const conn: any = { id: 'conn-1', displayName: 'Checkout API' };

    expect(
      registry
        .getOrThrow(DeployProvider.VERCEL)
        .buildWebhookUrl('https://api.example.com', 'wh_1'),
    ).toBe('https://api.example.com/v1/webhooks/deployments/vercel/wh_1');

    expect(
      registry
        .getOrThrow(DeployProvider.RENDER)
        .buildWebhookUrl('https://api.example.com', 'wh_2'),
    ).toBe('https://api.example.com/v1/webhooks/deployments/render/wh_2');

    expect(
      registry
        .getOrThrow(DeployProvider.CUSTOM)
        .buildWebhookUrl('https://api.example.com', 'wh_3'),
    ).toBe('https://api.example.com/v1/deployments/ingest');

    const sim = registry
      .getOrThrow(DeployProvider.RENDER)
      .buildSimulatedDeployment(conn, 'abcd', 'sha123', now);
    expect(sim.externalDeployId).toBe('dep-sim-abcd');
    expect(sim.deployUrl).toContain('onrender.com');
  });

  it('verifies Vercel webhook signatures and requires externalServiceId for Render background sync', () => {
    const { render, vercel } = setupRegistry();

    const payload = JSON.stringify({ type: 'deployment.succeeded' });
    const sig = crypto
      .createHmac('sha1', 'wh-secret')
      .update(payload)
      .digest('hex');

    expect(
      vercel.verifyWebhookSignature(payload, { vercelSignature: sig }, 'wh-secret'),
    ).toBe(true);
    expect(
      vercel.verifyWebhookSignature(
        payload,
        { vercelSignature: 'bad-sig' },
        'wh-secret',
      ),
    ).toBe(false);

    expect(render.canBackgroundSync({ externalServiceId: '' } as any)).toBe(false);
    expect(
      render.canBackgroundSync({ externalServiceId: 'srv-123' } as any),
    ).toBe(true);
  });
});
