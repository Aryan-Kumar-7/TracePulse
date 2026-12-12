import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { SlackOAuthService } from './slack-oauth.service';
import { encryptWebhookUrl } from '../notifications/webhook-crypto.util';

describe('SlackOAuthService', () => {
  let service: SlackOAuthService;
  let mockConfig: any;
  let mockPrisma: any;
  let mockRedis: any;
  let mockEngine: any;
  const originalFetch = global.fetch;

  beforeEach(() => {
    mockConfig = {
      get: vi.fn((key: string) => {
        const map: Record<string, string> = {
          SLACK_CLIENT_ID: 'slack-client-id',
          SLACK_CLIENT_SECRET: 'slack-client-secret',
          SLACK_REDIRECT_URI:
            'https://demo.ngrok-free.app/v1/integrations/slack/oauth/callback',
          'auth.frontendUrl': 'http://localhost:3000',
          'auth.jwtSecret': 'unit-test-signing-secret-32-chars!!',
          NOTIFICATION_ENCRYPTION_KEY: 'unit-test-encryption-secret-32-chars',
        };
        return map[key];
      }),
    };

    mockPrisma = {
      project: {
        findUnique: vi.fn(),
        update: vi.fn(),
      },
      slackInstallation: {
        upsert: vi.fn(),
      },
      notificationChannel: {
        deleteMany: vi.fn(),
      },
      $transaction: vi.fn(async (ops: any[]) => Promise.all(ops)),
    };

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

    mockEngine = {
      getEncryptionSecret: vi
        .fn()
        .mockReturnValue('unit-test-encryption-secret-32-chars'),
      resolveOwnedProject: vi.fn().mockResolvedValue({
        id: 'proj-1',
        name: 'Core',
        slug: 'core',
        ownerId: 'user-1',
        slackInstallationId: 'inst-1',
      }),
      listChannels: vi.fn().mockResolvedValue([]),
      createChannel: vi.fn().mockResolvedValue({ id: 'chan-wh-1' }),
    };

    service = new SlackOAuthService(
      mockConfig,
      mockPrisma,
      mockRedis,
      mockEngine,
    );
  });

  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('creates a signed authorize URL and consumes single-use state during callback', async () => {
    const authUrl = await service.createAuthorizeUrl('user-1', 'proj-1');
    const parsed = new URL(authUrl);
    expect(parsed.origin).toBe('https://slack.com');
    expect(parsed.searchParams.get('client_id')).toBe('slack-client-id');
    expect(parsed.searchParams.get('redirect_uri')).toBe(
      'https://demo.ngrok-free.app/v1/integrations/slack/oauth/callback',
    );
    const state = parsed.searchParams.get('state')!;
    expect(state).toContain('.');

    mockPrisma.project.findUnique.mockResolvedValue({
      id: 'proj-1',
      ownerId: 'user-1',
    });
    mockPrisma.slackInstallation.upsert.mockResolvedValue({
      id: 'inst-1',
      teamId: 'T999',
      teamName: 'Acme Engineering',
    });
    mockPrisma.project.update.mockResolvedValue({});

    global.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          ok: true,
          access_token: 'xoxb-secret-workspace-token',
          bot_user_id: 'U_BOT',
          scope: 'channels:read,groups:read,chat:write,chat:write.public',
          team: { id: 'T999', name: 'Acme Engineering' },
        }),
        { status: 200 },
      ),
    ) as any;

    const result = await service.handleOAuthCallback('oauth-code-1', state);
    expect(result).toEqual({
      mode: 'bot',
      projectId: 'proj-1',
      teamId: 'T999',
      teamName: 'Acme Engineering',
    });

    // Bot token stored encrypted at rest
    expect(mockPrisma.slackInstallation.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { teamId: 'T999' },
        create: expect.objectContaining({
          botToken: expect.stringMatching(/^enc:v1:/),
        }),
      }),
    );

    // Replaying the same state must fail
    await expect(
      service.handleOAuthCallback('oauth-code-1', state),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('rejects forged OAuth state signatures', async () => {
    await expect(
      service.handleOAuthCallback('code-1', 'abc123.forgedsig'),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('lists and sorts workspace channels using the decrypted bot token', async () => {
    const encryptedToken = encryptWebhookUrl(
      'xoxb-decrypted-token',
      'unit-test-encryption-secret-32-chars',
    );

    mockPrisma.project.findUnique.mockResolvedValue({
      id: 'proj-1',
      slackInstallation: {
        teamName: 'Acme Engineering',
        botToken: encryptedToken,
      },
    });

    global.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          ok: true,
          channels: [
            { id: 'C2', name: 'z-alerts', is_private: true, is_member: false, num_members: 4 },
            { id: 'C1', name: 'a-incidents', is_private: false, is_member: true, num_members: 20 },
          ],
        }),
        { status: 200 },
      ),
    ) as any;

    const res = await service.listWorkspaceChannels('user-1', 'proj-1');
    expect(res.teamName).toBe('Acme Engineering');
    expect(res.channels.map((c) => c.name)).toEqual(['a-incidents', 'z-alerts']);
    expect(res.channels[1].isPrivate).toBe(true);
  });

  it('disconnects workspace and enforces project ownership', async () => {
    mockEngine.resolveOwnedProject.mockRejectedValueOnce(
      new ForbiddenException('Forbidden'),
    );
    await expect(service.disconnectProject('user-1', 'proj-2')).rejects.toThrow(
      ForbiddenException,
    );

    const res = await service.disconnectProject('user-1', 'proj-1');
    expect(res).toEqual({ disconnected: true, projectId: 'proj-1' });
    expect(mockPrisma.$transaction).toHaveBeenCalledTimes(1);
  });

  it('supports Option 1 (incoming-webhook OAuth) end-to-end', async () => {
    const authUrl = await service.createAuthorizeUrl(
      'user-1',
      'proj-1',
      'webhook',
    );
    const parsed = new URL(authUrl);
    expect(parsed.searchParams.get('scope')).toBe('incoming-webhook');
    const state = parsed.searchParams.get('state')!;

    mockPrisma.project.findUnique.mockResolvedValue({
      id: 'proj-1',
      ownerId: 'user-1',
    });

    global.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          ok: true,
          team: { id: 'T111', name: 'Beta Team' },
          incoming_webhook: {
            url: 'https://hooks.slack.com/services/T111/B222/secretToken123',
            channel: '#ops-alerts',
            channel_id: 'C999',
          },
        }),
        { status: 200 },
      ),
    ) as any;

    const res = await service.handleOAuthCallback('code-wh', state);
    expect(res).toEqual({
      mode: 'webhook',
      projectId: 'proj-1',
      teamId: 'T111',
      teamName: 'Beta Team',
      channelName: '#ops-alerts',
    });
    expect(mockEngine.createChannel).toHaveBeenCalledWith(
      'user-1',
      expect.objectContaining({
        projectId: 'proj-1',
        name: '#ops-alerts',
        webhookUrl: 'https://hooks.slack.com/services/T111/B222/secretToken123',
      }),
    );
  });
});
