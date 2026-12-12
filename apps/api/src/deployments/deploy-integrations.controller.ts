import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Logger,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { FastifyReply } from 'fastify';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { DeployIntegrationsService } from './deploy-integrations.service';

@Controller('v1/integrations/deployments')
export class DeployIntegrationsController {
  private readonly logger = new Logger(DeployIntegrationsController.name);

  constructor(
    private readonly deployIntegrationsService: DeployIntegrationsService,
  ) {}

  /**
   * Returns 1-click Vercel & Render installation status and project connections.
   */
  @Get('status')
  @UseGuards(JwtAuthGuard)
  async getStatus(
    @CurrentUser() user: any,
    @Query('projectId') projectId?: string,
  ) {
    return this.deployIntegrationsService.getStatus(user.id, projectId);
  }

  /**
   * Generates a 1-click Vercel OAuth installation URL bound to the project.
   */
  @Get('vercel/oauth/url')
  @UseGuards(JwtAuthGuard)
  async getVercelOAuthUrl(
    @CurrentUser() user: any,
    @Query('projectId') projectId?: string,
  ) {
    const url = await this.deployIntegrationsService.createVercelAuthorizeUrl(
      user.id,
      projectId,
    );
    return { url };
  }

  /**
   * Public Vercel OAuth callback authenticated via single-use HMAC-signed Redis state.
   */
  @Get('vercel/oauth/callback')
  async handleVercelOAuthCallback(
    @Res() reply: FastifyReply,
    @Query('code') code?: string,
    @Query('state') state?: string,
    @Query('configurationId') configurationId?: string,
    @Query('teamId') teamId?: string,
    @Query('next') nextUrl?: string,
    @Query('error') oauthError?: string,
  ) {
    const frontendUrl = this.deployIntegrationsService.getFrontendUrl();

    if (oauthError) {
      return reply
        .status(302)
        .redirect(
          `${frontendUrl}/settings/integrations?vercel_error=${encodeURIComponent(oauthError)}`,
        );
    }

    try {
      const result =
        await this.deployIntegrationsService.handleVercelOAuthCallback(
          code || '',
          state || '',
          configurationId,
          teamId,
        );

      if (nextUrl && nextUrl.startsWith('https://vercel.com/')) {
        return reply.status(302).redirect(nextUrl);
      }

      return reply
        .status(302)
        .redirect(
          `${frontendUrl}/settings/integrations?vercel=connected&account=${encodeURIComponent(result.accountName)}&projectId=${encodeURIComponent(result.projectId)}`,
        );
    } catch (err: any) {
      this.logger.warn(
        `Vercel OAuth callback failed: ${err?.message || err}`,
      );
      return reply
        .status(302)
        .redirect(
          `${frontendUrl}/settings/integrations?vercel_error=${encodeURIComponent(err?.message || 'Vercel connection failed')}`,
        );
    }
  }

  /**
   * Fallback 1-step Vercel token connect (unlocks project dropdown when OAuth app is not configured).
   */
  @Post('vercel/connect-token')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async connectVercelWithToken(
    @CurrentUser() user: any,
    @Body() body: { projectId: string; token: string },
  ) {
    if (!body?.projectId || !body?.token) {
      throw new BadRequestException('projectId and token are required.');
    }
    return this.deployIntegrationsService.connectVercelWithToken(
      user.id,
      body.projectId,
      body.token,
    );
  }

  /**
   * Lists Vercel projects available to the connected Vercel installation.
   */
  @Get('vercel/projects')
  @UseGuards(JwtAuthGuard)
  async listVercelProjects(
    @CurrentUser() user: any,
    @Query('projectId') projectId: string,
  ) {
    if (!projectId) {
      throw new BadRequestException('projectId query parameter is required.');
    }
    return this.deployIntegrationsService.listVercelProjects(user.id, projectId);
  }

  /**
   * Links a selected Vercel project from the dropdown and performs immediate sync.
   */
  @Post('vercel/link-project')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async linkVercelProject(
    @CurrentUser() user: any,
    @Body()
    body: {
      projectId: string;
      vercelProjectId: string;
      vercelProjectName: string;
    },
  ) {
    if (!body?.projectId || !body?.vercelProjectId || !body?.vercelProjectName) {
      throw new BadRequestException(
        'projectId, vercelProjectId, and vercelProjectName are required.',
      );
    }
    return this.deployIntegrationsService.linkVercelProject(
      user.id,
      body.projectId,
      body.vercelProjectId,
      body.vercelProjectName,
    );
  }

  /**
   * Disconnects the Vercel installation from a project.
   */
  @Post('vercel/disconnect')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async disconnectVercel(
    @CurrentUser() user: any,
    @Body() body: { projectId: string },
  ) {
    if (!body?.projectId) {
      throw new BadRequestException('projectId is required.');
    }
    return this.deployIntegrationsService.disconnectVercel(
      user.id,
      body.projectId,
    );
  }

  /**
   * Connects a Render account once via API key to unlock the Render Service dropdown.
   */
  @Post('render/connect')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async connectRender(
    @CurrentUser() user: any,
    @Body() body: { projectId: string; apiKey: string },
  ) {
    if (!body?.projectId || !body?.apiKey) {
      throw new BadRequestException('projectId and apiKey are required.');
    }
    return this.deployIntegrationsService.connectRenderAccount(
      user.id,
      body.projectId,
      body.apiKey,
    );
  }

  /**
   * Lists Render services available in the connected Render workspace.
   */
  @Get('render/services')
  @UseGuards(JwtAuthGuard)
  async listRenderServices(
    @CurrentUser() user: any,
    @Query('projectId') projectId: string,
  ) {
    if (!projectId) {
      throw new BadRequestException('projectId query parameter is required.');
    }
    return this.deployIntegrationsService.listRenderServices(user.id, projectId);
  }

  /**
   * Links a selected Render service from the dropdown and performs immediate sync.
   */
  @Post('render/link-service')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async linkRenderService(
    @CurrentUser() user: any,
    @Body()
    body: {
      projectId: string;
      renderServiceId: string;
      renderServiceName: string;
    },
  ) {
    if (!body?.projectId || !body?.renderServiceId || !body?.renderServiceName) {
      throw new BadRequestException(
        'projectId, renderServiceId, and renderServiceName are required.',
      );
    }
    return this.deployIntegrationsService.linkRenderService(
      user.id,
      body.projectId,
      body.renderServiceId,
      body.renderServiceName,
    );
  }

  /**
   * Disconnects the Render installation from a project.
   */
  @Post('render/disconnect')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async disconnectRender(
    @CurrentUser() user: any,
    @Body() body: { projectId: string },
  ) {
    if (!body?.projectId) {
      throw new BadRequestException('projectId is required.');
    }
    return this.deployIntegrationsService.disconnectRender(
      user.id,
      body.projectId,
    );
  }
}
