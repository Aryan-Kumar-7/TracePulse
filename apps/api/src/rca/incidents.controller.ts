import {
  Body,
  Controller,
  Delete,
  Get,
  Patch,
  Post,
  Param,
  Query,
  NotFoundException,
  ForbiddenException,
  HttpCode,
  HttpStatus,
  UseGuards,
} from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsEnum, IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { PrismaService } from '../prisma/prisma.service';
import { RcaService } from './rca.service';
import {
  IncidentChatService,
  MAX_CHAT_MESSAGE_LENGTH,
} from './incident-chat.service';
import { IncidentStatus } from '@prisma/client';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';

class UpdateIncidentStatusDto {
  @IsEnum(IncidentStatus)
  status!: IncidentStatus;
}

class SendChatMessageDto {
  @IsString()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsNotEmpty({ message: 'Message cannot be empty.' })
  @MaxLength(MAX_CHAT_MESSAGE_LENGTH, {
    message: `Message cannot exceed ${MAX_CHAT_MESSAGE_LENGTH} characters.`,
  })
  message!: string;
}

@Controller(['incidents', 'v1/incidents'])
@UseGuards(JwtAuthGuard)
export class IncidentsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rcaService: RcaService,
    private readonly incidentChatService: IncidentChatService,
  ) {}

  /**
   * Verifies that an incident exists and belongs to a project owned by the user.
   */
  private async verifyIncidentOwnership(incidentId: string, userId: string) {
    const incident = await this.prisma.incident.findUnique({
      where: { id: incidentId },
      include: {
        project: {
          select: { id: true, name: true, slug: true, ownerId: true },
        },
        suspectDeployment: true,
      },
    });

    if (!incident) {
      throw new NotFoundException(`Incident with ID "${incidentId}" was not found.`);
    }

    if (incident.project?.ownerId !== userId) {
      throw new ForbiddenException(
        'You do not have permission to access this incident.',
      );
    }

    return incident;
  }

  /**
   * Lists recent incidents scoped to projects owned by the authenticated user.
   */
  @Get()
  async listIncidents(
    @CurrentUser() user: any,
    @Query('projectId') projectId?: string,
    @Query('status') status?: string,
    @Query('serviceName') serviceName?: string,
    @Query('limit') limit?: string,
  ) {
    const where: any = {};

    if (projectId) {
      const project = await this.prisma.project.findUnique({
        where: { id: projectId },
        select: { id: true, ownerId: true },
      });

      if (!project) {
        throw new NotFoundException(`Project with ID "${projectId}" not found.`);
      }

      if (project.ownerId !== user.id) {
        throw new ForbiddenException(
          'You do not have permission to view incidents for this project.',
        );
      }

      where.projectId = projectId;
    } else {
      where.project = { ownerId: user.id };
    }

    if (status && Object.values(IncidentStatus).includes(status as IncidentStatus)) {
      where.status = status as IncidentStatus;
    }
    if (serviceName) {
      where.serviceName = serviceName;
    }

    const take = limit ? Math.min(parseInt(limit, 10) || 50, 100) : 50;

    return this.prisma.incident.findMany({
      where,
      take,
      orderBy: { createdAt: 'desc' },
      include: {
        project: {
          select: { id: true, name: true, slug: true },
        },
        suspectDeployment: true,
      },
    });
  }

  /**
   * Fetches a single incident with its complete AI post-mortem report.
   */
  @Get(':id')
  async getIncident(
    @CurrentUser() user: any,
    @Param('id') id: string,
  ) {
    const incident = await this.verifyIncidentOwnership(id, user.id);
    const { ownerId: _ownerId, ...publicProject } = incident.project;
    return {
      ...incident,
      project: publicProject,
    };
  }

  /**
   * Manually re-triggers AI Root Cause Analysis diagnosis for a specific incident.
   */
  @Post(':id/diagnose')
  @HttpCode(HttpStatus.OK)
  async diagnoseIncident(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Query('traceId') traceId?: string,
  ) {
    await this.verifyIncidentOwnership(id, user.id);
    return this.rcaService.diagnoseIncident(id, traceId);
  }

  /**
   * Creates an official GitHub Issue for an incident with the AI post-mortem report.
   */
  @Post(':id/github-issue')
  @HttpCode(HttpStatus.OK)
  async createGithubIssue(
    @CurrentUser() user: any,
    @Param('id') id: string,
  ) {
    await this.verifyIncidentOwnership(id, user.id);
    return this.rcaService.createGithubIssue(id);
  }

  /**
   * Updates an incident's status (e.g. marking it RESOLVED or reopening it).
   */
  @Patch(':id/status')
  async updateIncidentStatus(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() dto: UpdateIncidentStatusDto,
  ) {
    await this.verifyIncidentOwnership(id, user.id);
    return this.rcaService.updateIncidentStatus(id, dto.status);
  }

  /**
   * Fetches persisted AI investigator chat history for an incident.
   */
  @Get(':id/chat')
  async getIncidentChat(
    @CurrentUser() user: any,
    @Param('id') id: string,
  ) {
    await this.verifyIncidentOwnership(id, user.id);
    const messages = await this.incidentChatService.getMessages(id);
    return {
      incidentId: id,
      messages,
    };
  }

  /**
   * Submits a follow-up question to the grounded AI investigator and persists both turns.
   */
  @Post(':id/chat')
  @HttpCode(HttpStatus.OK)
  async sendIncidentChatMessage(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() dto: SendChatMessageDto,
  ) {
    await this.verifyIncidentOwnership(id, user.id);
    return this.incidentChatService.sendMessage(id, user.id, dto.message);
  }

  /**
   * Clears the persisted AI investigator chat thread for an incident.
   */
  @Delete(':id/chat')
  async clearIncidentChat(
    @CurrentUser() user: any,
    @Param('id') id: string,
  ) {
    await this.verifyIncidentOwnership(id, user.id);
    const { deletedCount } = await this.incidentChatService.clearMessages(id);
    return {
      incidentId: id,
      cleared: true,
      deletedCount,
    };
  }
}
