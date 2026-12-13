import * as crypto from 'crypto';
import { describe, it, expect } from 'vitest';
import { DeployStatus } from '@prisma/client';
import {
  parseRenderWebhookPayload,
  parseVercelWebhookPayload,
  verifyRenderSignature,
  verifyVercelSignature,
} from './deploy-webhook.util';

describe('deploy-webhook.util', () => {
  describe('verifyVercelSignature', () => {
    const secret = 'tp_whsec_vercel_test_secret';
    const rawBody = Buffer.from(
      JSON.stringify({
        type: 'deployment.succeeded',
        payload: { deployment: { id: 'dpl_123', name: 'tracepulse-web' } },
      }),
    );

    it('accepts a valid HMAC-SHA1 x-vercel-signature', () => {
      const sig = crypto
        .createHmac('sha1', secret)
        .update(rawBody)
        .digest('hex');

      expect(verifyVercelSignature(rawBody, sig, secret)).toBe(true);
      expect(verifyVercelSignature(rawBody, `sha1=${sig}`, secret)).toBe(true);
    });

    it('rejects tampered payloads, wrong secrets, or malformed headers', () => {
      const sig = crypto
        .createHmac('sha1', secret)
        .update(rawBody)
        .digest('hex');

      expect(
        verifyVercelSignature(Buffer.from('{"tampered":true}'), sig, secret),
      ).toBe(false);
      expect(verifyVercelSignature(rawBody, sig, 'wrong-secret')).toBe(false);
      expect(verifyVercelSignature(rawBody, undefined, secret)).toBe(false);
      expect(verifyVercelSignature(rawBody, 'not-hex', secret)).toBe(false);
    });
  });

  describe('verifyRenderSignature', () => {
    const rawBody = Buffer.from(
      JSON.stringify({
        type: 'deploy_live',
        data: { id: 'dep-abc', serviceName: 'tracepulse-api' },
      }),
    );

    it('accepts valid render-signature HMAC-SHA256 header', () => {
      const secret = 'tp_whsec_render_secret';
      const sig = crypto
        .createHmac('sha256', secret)
        .update(rawBody)
        .digest('hex');

      expect(
        verifyRenderSignature(rawBody, { renderSignature: sig }, secret),
      ).toBe(true);
      expect(
        verifyRenderSignature(
          rawBody,
          { renderSignature: `sha256=${sig}` },
          secret,
        ),
      ).toBe(true);
    });

    it('accepts valid Svix webhook-signature with webhook-id and webhook-timestamp', () => {
      const rawKey = crypto.randomBytes(24);
      const svixSecret = `whsec_${rawKey.toString('base64')}`;
      const webhookId = 'msg_2abc123';
      const nowSec = 1_765_500_000;
      const webhookTimestamp = String(nowSec);
      const signedContent = `${webhookId}.${webhookTimestamp}.${rawBody.toString('utf8')}`;
      const v1Sig = crypto
        .createHmac('sha256', rawKey)
        .update(signedContent, 'utf8')
        .digest('base64');

      expect(
        verifyRenderSignature(
          rawBody,
          {
            webhookId,
            webhookTimestamp,
            webhookSignature: `v1,${v1Sig}`,
          },
          svixSecret,
          nowSec * 1000,
        ),
      ).toBe(true);

      // Reject stale timestamp outside ±5 minutes
      expect(
        verifyRenderSignature(
          rawBody,
          {
            webhookId,
            webhookTimestamp,
            webhookSignature: `v1,${v1Sig}`,
          },
          svixSecret,
          (nowSec + 600) * 1000,
        ),
      ).toBe(false);
    });

    it('rejects invalid Render signatures and Svix signatures missing timestamp/id headers', () => {
      expect(
        verifyRenderSignature(
          rawBody,
          { renderSignature: '0'.repeat(64) },
          'tp_whsec_render_secret',
        ),
      ).toBe(false);
      expect(
        verifyRenderSignature(rawBody, {}, 'tp_whsec_render_secret'),
      ).toBe(false);

      const rawKey = crypto.randomBytes(24);
      const svixSecret = `whsec_${rawKey.toString('base64')}`;
      const v1Sig = crypto
        .createHmac('sha256', rawKey)
        .update(rawBody.toString('utf8'), 'utf8')
        .digest('base64');
      expect(
        verifyRenderSignature(
          rawBody,
          { webhookSignature: `v1,${v1Sig}` },
          svixSecret,
        ),
      ).toBe(false);
    });
  });

  describe('parseVercelWebhookPayload', () => {
    it('parses deployment.succeeded production event with GitHub meta', () => {
      const parsed = parseVercelWebhookPayload({
        type: 'deployment.succeeded',
        createdAt: 1765500000000,
        payload: {
          target: 'production',
          deployment: {
            id: 'dpl_999',
            name: 'tracepulse-web',
            url: 'tracepulse-web-prod.vercel.app',
            meta: {
              githubCommitSha: 'abcdef1234567890',
              githubCommitMessage: 'feat: add deploy tracking',
              githubCommitAuthorName: 'Aryan Kumar',
              githubCommitRef: 'main',
            },
          },
        },
      });

      expect(parsed.externalDeployId).toBe('dpl_999');
      expect(parsed.serviceName).toBe('tracepulse-web');
      expect(parsed.environment).toBe('production');
      expect(parsed.status).toBe(DeployStatus.READY);
      expect(parsed.commitSha).toBe('abcdef1234567890');
      expect(parsed.commitMessage).toBe('feat: add deploy tracking');
      expect(parsed.commitAuthor).toBe('Aryan Kumar');
      expect(parsed.branch).toBe('main');
      expect(parsed.deployUrl).toBe('https://tracepulse-web-prod.vercel.app');

      const xssPayload = parseVercelWebhookPayload({
        type: 'deployment.succeeded',
        payload: {
          deployment: {
            id: 'dpl_xss',
            name: 'web',
            url: 'javascript:alert(1)',
          },
        },
      });
      expect(xssPayload.deployUrl).toBeNull();
    });

    it('maps deployment.created, deployment.error, and deployment.canceled statuses', () => {
      expect(
        parseVercelWebhookPayload({ type: 'deployment.created', payload: { id: '1' } })
          .status,
      ).toBe(DeployStatus.BUILDING);
      expect(
        parseVercelWebhookPayload({ type: 'deployment.error', payload: { id: '2' } })
          .status,
      ).toBe(DeployStatus.FAILED);
      expect(
        parseVercelWebhookPayload({ type: 'deployment.canceled', payload: { id: '3' } })
          .status,
      ).toBe(DeployStatus.CANCELED);
    });
  });

  describe('parseRenderWebhookPayload', () => {
    it('parses Render deploy_live and deploy_ended failure events', () => {
      const live = parseRenderWebhookPayload({
        type: 'deploy_live',
        timestamp: '2026-12-12T10:00:00.000Z',
        data: {
          id: 'dep-live-1',
          serviceId: 'srv-123',
          serviceName: 'order-service',
          status: 'live',
          branch: 'main',
          url: 'https://order-service.onrender.com',
          commit: {
            id: '1234567abcdef',
            message: 'fix: connection pool size',
            author: 'aryan',
          },
        },
      });

      expect(live.externalDeployId).toBe('dep-live-1');
      expect(live.serviceName).toBe('order-service');
      expect(live.status).toBe(DeployStatus.READY);
      expect(live.environment).toBe('production');
      expect(live.commitSha).toBe('1234567abcdef');
      expect(live.commitAuthor).toBe('aryan');

      const failed = parseRenderWebhookPayload({
        type: 'build_ended',
        data: {
          id: 'dep-fail-2',
          serviceName: 'order-service',
          status: 'build_failed',
        },
      });
      expect(failed.status).toBe(DeployStatus.FAILED);

      const canceled = parseRenderWebhookPayload({
        type: 'deploy_ended',
        data: {
          id: 'dep-cancel-3',
          serviceName: 'order-service',
          status: 'canceled',
        },
      });
      expect(canceled.status).toBe(DeployStatus.CANCELED);
    });
  });
});
