import { describe, it, expect, beforeEach, vi } from 'vitest';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { AlertSeverity, NotificationChannelType } from '@prisma/client';
import { SlackIntegrationsController } from './slack-integrations.controller';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';

describe('SlackIntegrationsController', () => {
  let controller: SlackIntegrationsController;
  let mockEngine: any;
  let mockSlackOAuth: any;
  const user1 = { id: 'user-1', email: 'alice@example.com' };

  const sampleOAuthChannelView = {
    id: 'chan-1',
    projectId: 'proj-1',
    type: NotificationChannelType.SLACK,
    deliveryMode: 'OAUTH_BOT' as const,
    name: '#incidents',
    webhookUrlMasked: null,
    slackChannelId: 'C12345',
    slackChannelName: 'incidents',
    isEnabled: true,
    minSeverity: AlertSeverity.P3,
    alertOnOpen: true,
    alertOnResolve: true,
    lastTriggeredAt: null,
    lastError: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  beforeEach(() => {
    mockEngine = {
      resolveOwnedProject: vi.fn().mockResolvedValue({
        id: 'proj-1',
        name: 'Core',
        slug: 'core',
        ownerId: 'user-1',
        slackInstallationId: 'inst-1',
      }),
      listChannels: vi.fn().mockResolvedValue([sampleOAuthChannelView]),
      createChannel: vi.fn().mockResolvedValue(sampleOAuthChannelView),
      updateChannel: vi.fn().mockResolvedValue({
        ...sampleOAuthChannelView,
        isEnabled: false,
      }),
      deleteChannel: vi.fn().mockResolvedValue({ deleted: true, id: 'chan-1' }),
      testChannel: vi.fn().mockResolvedValue({
        success: true,
        testedAt: '2026-12-12T00:00:00.000Z',
        channel: sampleOAuthChannelView,
      }),
    };

    mockSlackOAuth = {
      getFrontendUrl: vi.fn().mockReturnValue('http://localhost:3000'),
      getStatus: vi.fn().mockResolvedValue({
        isOAuthConfigured: true,
        project: { id: 'proj-1', name: 'Core', slackInstallation: { teamName: 'Acme' } },
        channels: [sampleOAuthChannelView],
      }),
      createAuthorizeUrl: vi
        .fn()
        .mockResolvedValue('https://slack.com/oauth/v2/authorize?client_id=123'),
      handleOAuthCallback: vi.fn().mockResolvedValue({
        mode: 'bot',
        projectId: 'proj-1',
        teamId: 'T123',
        teamName: 'Acme',
      }),
      listWorkspaceChannels: vi.fn().mockResolvedValue({
        teamName: 'Acme',
        channels: [{ id: 'C12345', name: 'incidents', isPrivate: false, isMember: true, numMembers: 12 }],
      }),
      disconnectProject: vi
        .fn()
        .mockResolvedValue({ disconnected: true, projectId: 'proj-1' }),
    };

    controller = new SlackIntegrationsController(mockEngine, mockSlackOAuth);
  });

  it('protects authenticated endpoints with JwtAuthGuard while keeping OAuth callback state-guarded', () => {
    const protectedMethods = [
      SlackIntegrationsController.prototype.getStatus,
      SlackIntegrationsController.prototype.getOAuthUrl,
      SlackIntegrationsController.prototype.listWorkspaceChannels,
      SlackIntegrationsController.prototype.disconnect,
      SlackIntegrationsController.prototype.listSlackChannels,
      SlackIntegrationsController.prototype.createSlackChannel,
      SlackIntegrationsController.prototype.updateSlackChannel,
      SlackIntegrationsController.prototype.deleteSlackChannel,
      SlackIntegrationsController.prototype.testSlackChannel,
    ];

    for (const method of protectedMethods) {
      const guards = Reflect.getMetadata(GUARDS_METADATA, method);
      expect(guards).toContain(JwtAuthGuard);
    }

    const callbackGuards = Reflect.getMetadata(
      GUARDS_METADATA,
      SlackIntegrationsController.prototype.handleOAuthCallback,
    );
    expect(callbackGuards).toBeUndefined();
  });

  it('supports OAuth status, authorize URL generation, workspace channel listing, and disconnect', async () => {
    const status = await controller.getStatus(user1, 'proj-1');
    expect(status.isOAuthConfigured).toBe(true);

    const authUrl = await controller.getOAuthUrl(user1, 'proj-1', 'webhook');
    expect(authUrl.url).toContain('slack.com/oauth/v2/authorize');
    expect(mockSlackOAuth.createAuthorizeUrl).toHaveBeenCalledWith(
      'user-1',
      'proj-1',
      'webhook',
    );

    const channelsRes = await controller.listWorkspaceChannels(user1, 'proj-1');
    expect(channelsRes.channels[0].name).toBe('incidents');

    const disc = await controller.disconnect(user1, { projectId: 'proj-1' });
    expect(disc.disconnected).toBe(true);
  });

  it('redirects cleanly from OAuth callback on success and error', async () => {
    const mockReply: any = {
      status: vi.fn().mockReturnThis(),
      redirect: vi.fn().mockReturnThis(),
    };

    await controller.handleOAuthCallback(mockReply, 'code-1', 'state-1');
    expect(mockReply.status).toHaveBeenCalledWith(302);
    expect(mockReply.redirect).toHaveBeenCalledWith(
      'http://localhost:3000/settings/integrations?slack=connected&team=Acme&projectId=proj-1',
    );

    mockSlackOAuth.handleOAuthCallback.mockResolvedValueOnce({
      mode: 'webhook',
      projectId: 'proj-1',
      teamId: 'T123',
      teamName: 'Acme',
      channelName: '#alerts',
    });
    await controller.handleOAuthCallback(mockReply, 'code-wh', 'state-wh');
    expect(mockReply.redirect).toHaveBeenLastCalledWith(
      'http://localhost:3000/settings/integrations?slack=webhook_connected&team=Acme&channel=%23alerts&projectId=proj-1',
    );

    await controller.handleOAuthCallback(
      mockReply,
      undefined,
      undefined,
      'access_denied',
    );
    expect(mockReply.redirect).toHaveBeenLastCalledWith(
      'http://localhost:3000/settings/integrations?slack_error=access_denied',
    );
  });

  it('supports creating both OAuth-backed Slack channels and validated webhook fallback channels', async () => {
    const oauthCreated = await controller.createSlackChannel(user1, {
      projectId: 'proj-1',
      slackChannelId: 'C12345',
      slackChannelName: 'incidents',
    });
    expect(oauthCreated.channel.deliveryMode).toBe('OAUTH_BOT');
    expect(mockEngine.createChannel).toHaveBeenCalledWith(
      'user-1',
      expect.objectContaining({
        projectId: 'proj-1',
        slackChannelId: 'C12345',
        slackChannelName: 'incidents',
      }),
    );

    await expect(
      controller.createSlackChannel(user1, {
        projectId: 'proj-1',
        name: '#bad',
        webhookUrl: 'https://evil.example.com/hook',
      }),
    ).rejects.toThrow(BadRequestException);

    mockEngine.createChannel.mockRejectedValueOnce(
      new ForbiddenException('Not owner'),
    );
    await expect(
      controller.createSlackChannel(user1, {
        projectId: 'proj-other',
        slackChannelId: 'C12345',
      }),
    ).rejects.toThrow(ForbiddenException);
  });
});
