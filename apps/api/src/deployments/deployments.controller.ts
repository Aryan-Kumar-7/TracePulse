import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { DeployProvider } from '@prisma/client';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { CurrentUser } from '../auth/current-user.decorator';
import { DeploymentsService } from './deployments.service';
import {
  CreateDeployConnectionDto,
  IngestDeploymentDto,
  UpdateDeployConnectionDto,
} from './dto/deployments.dto';

@Controller('v1/deployments')
export class DeploymentsController {
  constructor(private readonly deploymentsService: DeploymentsService) {}

  /**
   * CI/CD deployment ingestion endpoint authenticated via project `x-tracepulse-key` (`tp_live_...`).
   */
  @Post('ingest')
  @HttpCode(HttpStatus.OK)
  async ingestDeployment(
    @Body() dto: IngestDeploymentDto,
    @Headers('x-tracepulse-key') tracePulseKey: string | undefined,
    @Headers('x-tracepulse-api-key') tracePulseApiKey: string | undefined,
    @Headers('authorization') authHeader: string | undefined,
  ) {
    const rawApiKey =
      tracePulseKey ||
      tracePulseApiKey ||
      (authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : undefined);

    const deployment = await this.deploymentsService.ingestGenericDeployment(
      rawApiKey,
      dto,
    );
    return { deployment };
  }

  /**
   * Lists recent deployments for the active owned project.
   */
  @Get()
  @UseGuards(JwtAuthGuard)
  async listDeployments(
    @CurrentUser() user: any,
    @Query('projectId') projectId?: string,
    @Query('environment') environment?: string,
    @Query('provider') provider?: DeployProvider,
    @Query('limit') limit?: string,
  ) {
    const parsedLimit = limit ? parseInt(limit, 10) : 30;
    const deployments = await this.deploymentsService.listDeployments(user.id, {
      projectId,
      environment,
      provider,
      limit: Number.isNaN(parsedLimit) ? 30 : parsedLimit,
    });
    return { deployments };
  }

  /**
   * Lists Render/Vercel/Custom deployment connections for a project (secrets masked).
   */
  @Get('connections')
  @UseGuards(JwtAuthGuard)
  async listConnections(
    @CurrentUser() user: any,
    @Query('projectId') projectId?: string,
  ) {
    const connections = await this.deploymentsService.listConnections(
      user.id,
      projectId,
    );
    return { connections };
  }

  /**
   * Creates a new per-project Render/Vercel/Custom deployment connection.
   */
  @Post('connections')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'MEMBER')
  async createConnection(
    @CurrentUser() user: any,
    @Body() dto: CreateDeployConnectionDto,
  ) {
    return this.deploymentsService.createConnection(user.id, dto);
  }

  /**
   * Updates display name, external service ID, enabled status, or encrypted API token.
   */
  @Patch('connections/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'MEMBER')
  async updateConnection(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() dto: UpdateDeployConnectionDto,
  ) {
    const connection = await this.deploymentsService.updateConnection(
      user.id,
      id,
      dto,
    );
    return { connection };
  }

  /**
   * Reveals the decrypted webhook signing secret to the owning user.
   */
  @Get('connections/:id/secret')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'MEMBER')
  async revealSecret(@CurrentUser() user: any, @Param('id') id: string) {
    return this.deploymentsService.revealConnectionSecret(user.id, id);
  }

  /**
   * Rotates the per-connection webhook signing secret.
   */
  @Post('connections/:id/rotate-secret')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'MEMBER')
  async rotateSecret(@CurrentUser() user: any, @Param('id') id: string) {
    return this.deploymentsService.rotateConnectionSecret(user.id, id);
  }

  /**
   * Pulls recent deployments from Render or Vercel using the user's encrypted per-project API token.
   */
  @Post('connections/:id/sync')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'MEMBER')
  async syncConnection(@CurrentUser() user: any, @Param('id') id: string) {
    return this.deploymentsService.syncConnection(user.id, id);
  }

  /**
   * Simulates a realistic deployment event for 1-click local verification.
   */
  @Post('connections/:id/test')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'MEMBER')
  async testConnection(@CurrentUser() user: any, @Param('id') id: string) {
    return this.deploymentsService.testConnection(user.id, id);
  }

  /**
   * Deletes a deployment connection.
   */
  @Delete('connections/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'MEMBER')
  async deleteConnection(@CurrentUser() user: any, @Param('id') id: string) {
    return this.deploymentsService.deleteConnection(user.id, id);
  }
}
