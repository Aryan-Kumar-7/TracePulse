import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ProjectsService } from './projects.service';
import { CreateProjectDto } from './dto/create-project.dto';
import { CreateApiKeyDto } from './dto/create-api-key.dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { CurrentUser } from '../auth/current-user.decorator';

@Controller('v1/projects')
@UseGuards(JwtAuthGuard, RolesGuard)
export class ProjectsController {
  constructor(private readonly projectsService: ProjectsService) {}

  /**
   * Lists all projects the logged-in user owns or belongs to.
   */
  @Get()
  async listProjects(@CurrentUser() user: any) {
    return this.projectsService.listUserProjects(user.id);
  }

  /**
   * Creates a new project with a unique slug.
   */
  @Post()
  @Roles('ADMIN', 'MEMBER')
  @HttpCode(HttpStatus.CREATED)
  async createProject(
    @CurrentUser() user: any,
    @Body() dto: CreateProjectDto,
  ) {
    return this.projectsService.createProject(user.id, dto);
  }

  /**
   * Gets project details by ID.
   */
  @Get(':id')
  async getProject(
    @CurrentUser() user: any,
    @Param('id') projectId: string,
  ) {
    return this.projectsService.getProjectById(projectId, user.id);
  }

  /**
   * Deletes a project.
   */
  @Delete(':id')
  @Roles('ADMIN', 'MEMBER')
  async deleteProject(
    @CurrentUser() user: any,
    @Param('id') projectId: string,
  ) {
    return this.projectsService.deleteProject(projectId, user.id);
  }

  /**
   * Lists active API keys for a project.
   */
  @Get(':id/api-keys')
  async listApiKeys(
    @CurrentUser() user: any,
    @Param('id') projectId: string,
  ) {
    return this.projectsService.listApiKeys(projectId, user.id);
  }

  /**
   * Generates a new secret API key (`tp_live_<32_random_hex>`) and stores only its SHA-256 hash.
   */
  @Post(':id/api-keys')
  @Roles('ADMIN', 'MEMBER')
  @HttpCode(HttpStatus.CREATED)
  async createApiKey(
    @CurrentUser() user: any,
    @Param('id') projectId: string,
    @Body() dto: CreateApiKeyDto,
  ) {
    return this.projectsService.createApiKey(projectId, user.id, dto);
  }

  /**
   * Revokes/deletes an API key.
   */
  @Delete(':id/api-keys/:keyId')
  @Roles('ADMIN', 'MEMBER')
  async revokeApiKey(
    @CurrentUser() user: any,
    @Param('id') projectId: string,
    @Param('keyId') keyId: string,
  ) {
    return this.projectsService.revokeApiKey(projectId, keyId, user.id);
  }
}
