import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Logger,
  Param,
  Patch,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { FastifyReply } from 'fastify';
import { NotificationChannelType } from '@prisma/client';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { CurrentUser } from '../auth/current-user.decorator';
import { NotificationEngineService } from '../notifications/notification-engine.service';
import { SlackOAuthMode, SlackOAuthService } from './slack-oauth.service';
import { CreateSlackChannelDto } from './dto/create-slack-channel.dto';
import { UpdateSlackChannelDto } from './dto/update-slack-channel.dto';
import { DisconnectSlackDto } from './dto/disconnect-slack.dto';
import { validateSlackWebhookUrl } from './slack-webhook.validator';

@Controller(['integrations/slack', 'v1/integrations/slack'])
export class SlackIntegrationsController {
  private readonly logger = new Logger(SlackIntegrationsController.name);

  constructor(
    private readonly notificationEngine: NotificationEngineService,
    private readonly slackOAuthService: SlackOAuthService,
  ) {}

  /**
   * Returns Slack OAuth status, connected workspace info, and configured alert channels.
   */
  @Get('status')
  @UseGuards(JwtAuthGuard)
  async getStatus(
    @CurrentUser() user: any,
    @Query('projectId') projectId?: string,
  ) {
    return this.slackOAuthService.getStatus(user.id, projectId);
  }

  /**
   * Generates a 1-click Slack OAuth v2 authorization URL bound to the user's project.
   */
  @Get('oauth/url')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'MEMBER')
  async getOAuthUrl(
    @CurrentUser() user: any,
    @Query('projectId') projectId?: string,
    @Query('mode') mode?: string,
  ) {
    const parsedMode: SlackOAuthMode | undefined =
      mode === 'webhook' || mode === 'bot' ? mode : undefined;
    const url = await this.slackOAuthService.createAuthorizeUrl(
      user.id,
      projectId,
      parsedMode,
    );
    return { url };
  }

  /**
   * Public Slack OAuth callback endpoint. Authenticates via single-use HMAC-signed Redis state
   * so it works seamlessly across ngrok tunnels and production domains.
   */
  @Get('oauth/callback')
  async handleOAuthCallback(
    @Res() reply: FastifyReply,
    @Query('code') code?: string,
    @Query('state') state?: string,
    @Query('error') oauthError?: string,
  ) {
    const frontendUrl = this.slackOAuthService.getFrontendUrl();

    if (oauthError) {
      return reply
        .status(302)
        .redirect(
          `${frontendUrl}/settings/integrations?slack_error=${encodeURIComponent(oauthError)}`,
        );
    }

    try {
      const result = await this.slackOAuthService.handleOAuthCallback(
        code || '',
        state || '',
      );
      if (result.mode === 'webhook') {
        return reply
          .status(302)
          .redirect(
            `${frontendUrl}/settings/integrations?slack=webhook_connected&team=${encodeURIComponent(result.teamName)}&channel=${encodeURIComponent(result.channelName || '')}&projectId=${encodeURIComponent(result.projectId)}`,
          );
      }
      return reply
        .status(302)
        .redirect(
          `${frontendUrl}/settings/integrations?slack=connected&team=${encodeURIComponent(result.teamName)}&projectId=${encodeURIComponent(result.projectId)}`,
        );
    } catch (err: any) {
      this.logger.warn(
        `Slack OAuth callback failed: ${err?.message || err}`,
      );
      return reply
        .status(302)
        .redirect(
          `${frontendUrl}/settings/integrations?slack_error=${encodeURIComponent('oauth_failed')}`,
        );
    }
  }

  /**
   * Lists public and private Slack channels available in the connected workspace.
   */
  @Get('channels')
  @UseGuards(JwtAuthGuard)
  async listWorkspaceChannels(
    @CurrentUser() user: any,
    @Query('projectId') projectId: string,
  ) {
    if (!projectId) {
      throw new BadRequestException('projectId query parameter is required.');
    }
    return this.slackOAuthService.listWorkspaceChannels(user.id, projectId);
  }

  /**
   * Disconnects the Slack workspace OAuth installation from an owned project.
   */
  @Post('disconnect')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'MEMBER')
  @HttpCode(HttpStatus.OK)
  async disconnect(
    @CurrentUser() user: any,
    @Body() body: DisconnectSlackDto,
  ) {
    if (!body?.projectId) {
      throw new BadRequestException('projectId is required.');
    }
    return this.slackOAuthService.disconnectProject(user.id, body.projectId);
  }

  /**
   * Lists configured Slack alert channels for an owned project.
   */
  @Get()
  @UseGuards(JwtAuthGuard)
  async listSlackChannels(
    @CurrentUser() user: any,
    @Query('projectId') projectId?: string,
  ) {
    const project = await this.notificationEngine.resolveOwnedProject(
      user.id,
      projectId,
    );
    if (!project) {
      return { projectId: null, channels: [] };
    }

    const channels = await this.notificationEngine.listChannels(
      user.id,
      project.id,
      NotificationChannelType.SLACK,
    );

    return {
      projectId: project.id,
      channels,
    };
  }

  /**
   * Adds a Slack alert channel (either via connected OAuth workspace channel or manual webhook URL).
   */
  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'MEMBER')
  @HttpCode(HttpStatus.CREATED)
  async createSlackChannel(
    @CurrentUser() user: any,
    @Body() dto: CreateSlackChannelDto,
  ) {
    const hasOAuthChannel = Boolean(dto.slackChannelId?.trim());
    const hasWebhook = Boolean(dto.webhookUrl?.trim());

    if (!hasOAuthChannel && !hasWebhook) {
      throw new BadRequestException(
        'Select a Slack channel from your connected workspace or provide a valid Slack webhook URL.',
      );
    }

    const validatedUrl = hasWebhook
      ? validateSlackWebhookUrl(dto.webhookUrl!)
      : undefined;

    const channelName =
      dto.name?.trim() ||
      (dto.slackChannelName
        ? `#${dto.slackChannelName.replace(/^#/, '').trim()}`
        : dto.slackChannelId?.trim() || 'Slack Channel');

    const channel = await this.notificationEngine.createChannel(user.id, {
      projectId: dto.projectId,
      type: NotificationChannelType.SLACK,
      name: channelName,
      webhookUrl: validatedUrl,
      slackChannelId: dto.slackChannelId?.trim(),
      slackChannelName: dto.slackChannelName?.replace(/^#/, '').trim(),
      isEnabled: dto.isEnabled,
      minSeverity: dto.minSeverity,
      alertOnOpen: dto.alertOnOpen,
      alertOnResolve: dto.alertOnResolve,
    });

    return { channel };
  }

  /**
   * Updates settings or rotates the webhook URL for an owned Slack channel.
   */
  @Patch(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'MEMBER')
  async updateSlackChannel(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() dto: UpdateSlackChannelDto,
  ) {
    const validatedUrl =
      dto.webhookUrl !== undefined
        ? validateSlackWebhookUrl(dto.webhookUrl)
        : undefined;

    const channel = await this.notificationEngine.updateChannel(
      id,
      user.id,
      {
        name: dto.name,
        webhookUrl: validatedUrl,
        slackChannelId: dto.slackChannelId,
        slackChannelName: dto.slackChannelName,
        isEnabled: dto.isEnabled,
        minSeverity: dto.minSeverity,
        alertOnOpen: dto.alertOnOpen,
        alertOnResolve: dto.alertOnResolve,
      },
      NotificationChannelType.SLACK,
    );

    return { channel };
  }

  /**
   * Removes an owned Slack channel subscription.
   */
  @Delete(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'MEMBER')
  async deleteSlackChannel(
    @CurrentUser() user: any,
    @Param('id') id: string,
  ) {
    return this.notificationEngine.deleteChannel(
      id,
      user.id,
      NotificationChannelType.SLACK,
    );
  }

  /**
   * Sends an immediate test message to verify Slack delivery.
   */
  @Post(':id/test')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'MEMBER')
  @HttpCode(HttpStatus.OK)
  async testSlackChannel(@CurrentUser() user: any, @Param('id') id: string) {
    return this.notificationEngine.testChannel(
      id,
      user.id,
      NotificationChannelType.SLACK,
    );
  }
}
