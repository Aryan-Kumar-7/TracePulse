import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NotificationChannelType } from '@prisma/client';
import * as crypto from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { DEV_DEFAULT_JWT_SECRET } from '../config/auth.config';
import { NotificationEngineService } from '../notifications/notification-engine.service';
import {
  decryptWebhookUrl,
  encryptWebhookUrl,
} from '../notifications/webhook-crypto.util';
import { validateSlackWebhookUrl } from './slack-webhook.validator';

const SLACK_OAUTH_STATE_PREFIX = 'slack:oauth:state:';
const SLACK_OAUTH_STATE_TTL_SECONDS = 600;
const SLACK_API_TIMEOUT_MS = 8000;
const SLACK_BOT_SCOPES = [
  'channels:read',
  'groups:read',
  'chat:write',
  'chat:write.public',
];
const SLACK_WEBHOOK_SCOPES = ['incoming-webhook'];

export type SlackOAuthMode = 'bot' | 'webhook';
export type SlackOAuthConfigMode = 'both' | 'bot' | 'webhook';

export interface SlackWorkspaceChannel {
  id: string;
  name: string;
  isPrivate: boolean;
  isMember: boolean;
  numMembers: number;
}

@Injectable()
export class SlackOAuthService {
  private readonly logger = new Logger(SlackOAuthService.name);

  constructor(
    private readonly configService: ConfigService,
    private readonly prisma: PrismaService,
    private readonly redisService: RedisService,
    private readonly notificationEngine: NotificationEngineService,
  ) {}

  private getClientId(): string | undefined {
    return (
      this.configService?.get<string>('SLACK_CLIENT_ID')?.trim() ||
      process.env.SLACK_CLIENT_ID?.trim() ||
      undefined
    );
  }

  private getClientSecret(): string | undefined {
    return (
      this.configService?.get<string>('SLACK_CLIENT_SECRET')?.trim() ||
      process.env.SLACK_CLIENT_SECRET?.trim() ||
      undefined
    );
  }

  private getRedirectUri(): string {
    return (
      this.configService?.get<string>('SLACK_REDIRECT_URI')?.trim() ||
      process.env.SLACK_REDIRECT_URI?.trim() ||
      'http://localhost:4000/v1/integrations/slack/oauth/callback'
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

  isOAuthConfigured(): boolean {
    return Boolean(this.getClientId() && this.getClientSecret());
  }

  getConfiguredOAuthMode(): SlackOAuthConfigMode {
    const raw = (
      this.configService?.get<string>('SLACK_OAUTH_MODE') ||
      process.env.SLACK_OAUTH_MODE ||
      'both'
    )
      .trim()
      .toLowerCase();

    if (raw === 'bot' || raw === 'webhook' || raw === 'both') {
      return raw;
    }
    return 'both';
  }

  getAvailableOAuthModes(): { bot: boolean; webhook: boolean } {
    if (!this.isOAuthConfigured()) {
      return { bot: false, webhook: false };
    }
    const mode = this.getConfiguredOAuthMode();
    return {
      bot: mode === 'both' || mode === 'bot',
      webhook: mode === 'both' || mode === 'webhook',
    };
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
      throw new UnauthorizedException('Malformed Slack OAuth state parameter.');
    }

    const [nonce, providedSig] = parts;
    const expectedSig = this.signNonce(nonce);

    const providedBuf = Buffer.from(providedSig, 'utf8');
    const expectedBuf = Buffer.from(expectedSig, 'utf8');

    if (
      providedBuf.length !== expectedBuf.length ||
      !crypto.timingSafeEqual(providedBuf, expectedBuf)
    ) {
      throw new UnauthorizedException('Invalid Slack OAuth state signature.');
    }

    return nonce;
  }

  /**
   * Generates a 1-click Slack OAuth v2 authorization URL bound to an owned project
   * via a single-use HMAC-signed Redis state token.
   * Supports both `bot` (workspace Bot API + channel dropdown) and `webhook` (incoming-webhook only).
   */
  async createAuthorizeUrl(
    userId: string,
    projectId?: string,
    requestedMode?: SlackOAuthMode,
  ): Promise<string> {
    if (!this.isOAuthConfigured()) {
      throw new BadRequestException(
        'Slack App OAuth is not configured on this server (missing SLACK_CLIENT_ID / SLACK_CLIENT_SECRET).',
      );
    }

    const available = this.getAvailableOAuthModes();
    const mode: SlackOAuthMode =
      requestedMode || (available.bot ? 'bot' : 'webhook');

    if (mode === 'bot' && !available.bot) {
      throw new BadRequestException(
        'Slack Bot OAuth mode is disabled by SLACK_OAUTH_MODE.',
      );
    }
    if (mode === 'webhook' && !available.webhook) {
      throw new BadRequestException(
        'Slack Webhook OAuth mode is disabled by SLACK_OAUTH_MODE.',
      );
    }

    const project = await this.notificationEngine.resolveOwnedProject(
      userId,
      projectId,
    );
    if (!project) {
      throw new NotFoundException(
        'No project found for the authenticated user to connect Slack.',
      );
    }

    const nonce = crypto.randomBytes(24).toString('hex');
    await this.redisService.setWithTtl(
      `${SLACK_OAUTH_STATE_PREFIX}${nonce}`,
      JSON.stringify({ userId, projectId: project.id, mode }),
      SLACK_OAUTH_STATE_TTL_SECONDS,
    );

    const scopes = mode === 'webhook' ? SLACK_WEBHOOK_SCOPES : SLACK_BOT_SCOPES;
    const state = `${nonce}.${this.signNonce(nonce)}`;
    const params = new URLSearchParams({
      client_id: this.getClientId()!,
      scope: scopes.join(','),
      redirect_uri: this.getRedirectUri(),
      state,
    });

    return `https://slack.com/oauth/v2/authorize?${params.toString()}`;
  }

  /**
   * Consumes the single-use OAuth state, exchanges the authorization code,
   * and either saves a 1-click incoming webhook channel (Option 1) or links
   * the workspace bot installation (Option 2).
   */
  async handleOAuthCallback(code: string, state: string): Promise<{
    mode: SlackOAuthMode;
    projectId: string;
    teamId: string;
    teamName: string;
    channelName?: string;
  }> {
    if (!this.isOAuthConfigured()) {
      throw new BadRequestException(
        'Slack App OAuth is not configured on this server.',
      );
    }

    if (!code || !state) {
      throw new BadRequestException(
        'Missing Slack OAuth code or state parameter.',
      );
    }

    const nonce = this.verifySignedState(state);
    const storedRaw = await this.redisService.getAndDelete(
      `${SLACK_OAUTH_STATE_PREFIX}${nonce}`,
    );

    if (!storedRaw) {
      throw new UnauthorizedException(
        'Slack OAuth session expired or already used. Please try connecting again.',
      );
    }

    let parsedState: { userId: string; projectId: string; mode?: SlackOAuthMode };
    try {
      parsedState = JSON.parse(storedRaw);
    } catch {
      throw new UnauthorizedException('Corrupted Slack OAuth state payload.');
    }

    const mode: SlackOAuthMode =
      parsedState.mode === 'webhook' ? 'webhook' : 'bot';

    const project = await this.prisma.project.findUnique({
      where: { id: parsedState.projectId },
      select: { id: true, ownerId: true },
    });

    if (!project) {
      throw new NotFoundException('Target project no longer exists.');
    }
    if (project.ownerId !== parsedState.userId) {
      throw new ForbiddenException(
        'You do not have permission to connect Slack to this project.',
      );
    }

    const formBody = new URLSearchParams({
      client_id: this.getClientId()!,
      client_secret: this.getClientSecret()!,
      code,
      redirect_uri: this.getRedirectUri(),
    });

    const response = await fetch('https://slack.com/api/oauth.v2.access', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: formBody.toString(),
      signal: AbortSignal.timeout(SLACK_API_TIMEOUT_MS),
    });

    const data = (await response.json()) as {
      ok?: boolean;
      error?: string;
      access_token?: string;
      bot_user_id?: string;
      scope?: string;
      team?: { id?: string; name?: string };
      incoming_webhook?: {
        url?: string;
        channel?: string;
        channel_id?: string;
        configuration_url?: string;
      };
    };

    if (!response.ok || !data?.ok || !data.team?.id) {
      throw new BadRequestException(
        `Slack OAuth exchange failed: ${data?.error || response.statusText || 'unknown_error'}`,
      );
    }

    const teamId = data.team.id;
    const teamName = data.team.name || teamId;

    if (mode === 'webhook') {
      if (!data.incoming_webhook?.url) {
        throw new BadRequestException(
          'Slack OAuth response did not include an incoming webhook URL.',
        );
      }

      const validatedWebhookUrl = validateSlackWebhookUrl(
        data.incoming_webhook.url,
      );
      const rawChannel = data.incoming_webhook.channel?.trim() || 'slack-alerts';
      const channelName = rawChannel.startsWith('#')
        ? rawChannel
        : `#${rawChannel}`;

      await this.notificationEngine.createChannel(parsedState.userId, {
        projectId: project.id,
        type: NotificationChannelType.SLACK,
        name: channelName,
        webhookUrl: validatedWebhookUrl,
      });

      this.logger.log(
        `Connected 1-click Slack webhook (${channelName}) from workspace "${teamName}" to project ${project.id}.`,
      );

      return {
        mode: 'webhook',
        projectId: project.id,
        teamId,
        teamName,
        channelName,
      };
    }

    if (!data.access_token) {
      throw new BadRequestException(
        'Slack OAuth response did not include a workspace bot token.',
      );
    }

    const encryptedBotToken = encryptWebhookUrl(
      data.access_token,
      this.notificationEngine.getEncryptionSecret(),
    );

    const installation = await this.prisma.slackInstallation.upsert({
      where: { teamId },
      create: {
        teamId,
        teamName,
        botToken: encryptedBotToken,
        botUserId: data.bot_user_id || null,
        scope: data.scope || null,
      },
      update: {
        teamName,
        botToken: encryptedBotToken,
        botUserId: data.bot_user_id || null,
        scope: data.scope || null,
      },
    });

    await this.prisma.project.update({
      where: { id: project.id },
      data: {
        slackInstallationId: installation.id,
      },
    });

    this.logger.log(
      `Connected Slack workspace "${teamName}" (${teamId}) to project ${project.id}.`,
    );

    return {
      mode: 'bot',
      projectId: project.id,
      teamId,
      teamName,
    };
  }

  /**
   * Returns Slack integration status and configured alert channels for an owned project.
   */
  async getStatus(userId: string, projectId?: string) {
    const isOAuthConfigured = this.isOAuthConfigured();
    const oauthModes = this.getAvailableOAuthModes();
    const owned = await this.notificationEngine.resolveOwnedProject(
      userId,
      projectId,
    );

    if (!owned) {
      return {
        isOAuthConfigured,
        oauthModes,
        project: null,
        channels: [],
      };
    }

    const project = await this.prisma.project.findUnique({
      where: { id: owned.id },
      select: {
        id: true,
        name: true,
        slug: true,
        slackInstallation: {
          select: {
            id: true,
            teamId: true,
            teamName: true,
            botUserId: true,
            createdAt: true,
          },
        },
      },
    });

    const channels = await this.notificationEngine.listChannels(
      userId,
      owned.id,
      NotificationChannelType.SLACK,
    );

    return {
      isOAuthConfigured,
      oauthModes,
      project,
      channels,
    };
  }

  /**
   * Lists public & private Slack channels visible to the connected workspace bot.
   */
  async listWorkspaceChannels(
    userId: string,
    projectId: string,
  ): Promise<{ teamName: string; channels: SlackWorkspaceChannel[] }> {
    const owned = await this.notificationEngine.resolveOwnedProject(
      userId,
      projectId,
    );
    if (!owned) {
      throw new NotFoundException(`Project with ID "${projectId}" not found.`);
    }

    const project = await this.prisma.project.findUnique({
      where: { id: owned.id },
      include: { slackInstallation: true },
    });

    if (!project?.slackInstallation) {
      throw new BadRequestException(
        'Slack workspace is not connected for this project.',
      );
    }

    const botToken = decryptWebhookUrl(
      project.slackInstallation.botToken,
      this.notificationEngine.getEncryptionSecret(),
    );

    const params = new URLSearchParams({
      types: 'public_channel,private_channel',
      exclude_archived: 'true',
      limit: '200',
    });

    const response = await fetch(
      `https://slack.com/api/conversations.list?${params.toString()}`,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${botToken}`,
        },
        signal: AbortSignal.timeout(SLACK_API_TIMEOUT_MS),
      },
    );

    const data = (await response.json()) as {
      ok?: boolean;
      error?: string;
      channels?: Array<{
        id: string;
        name: string;
        is_private?: boolean;
        is_member?: boolean;
        num_members?: number;
      }>;
    };

    if (!response.ok || !data?.ok) {
      throw new BadRequestException(
        `Unable to list Slack channels: ${data?.error || response.statusText || 'unknown_error'}`,
      );
    }

    const channels: SlackWorkspaceChannel[] = (data.channels || [])
      .map((ch) => ({
        id: ch.id,
        name: ch.name,
        isPrivate: Boolean(ch.is_private),
        isMember: Boolean(ch.is_member),
        numMembers: ch.num_members || 0,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));

    return {
      teamName: project.slackInstallation.teamName,
      channels,
    };
  }

  /**
   * Disconnects the Slack workspace installation from an owned project and removes
   * OAuth-backed Slack channel subscriptions for that project.
   */
  async disconnectProject(userId: string, projectId: string) {
    const owned = await this.notificationEngine.resolveOwnedProject(
      userId,
      projectId,
    );
    if (!owned) {
      throw new NotFoundException(`Project with ID "${projectId}" not found.`);
    }

    await this.prisma.$transaction([
      this.prisma.project.update({
        where: { id: owned.id },
        data: { slackInstallationId: null },
      }),
      this.prisma.notificationChannel.deleteMany({
        where: {
          projectId: owned.id,
          type: NotificationChannelType.SLACK,
          slackChannelId: { not: null },
        },
      }),
    ]);

    this.logger.log(`Disconnected Slack workspace from project ${owned.id}.`);
    return { disconnected: true, projectId: owned.id };
  }
}
