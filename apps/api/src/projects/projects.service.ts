import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectAuthorizationService } from '../common/project-authorization.service';
import { CreateProjectDto } from './dto/create-project.dto';
import { CreateApiKeyDto } from './dto/create-api-key.dto';
import { generateApiKey } from '../auth/api-key.util';

@Injectable()
export class ProjectsService {
  private readonly logger = new Logger(ProjectsService.name);
  private readonly projectAuth: ProjectAuthorizationService;

  constructor(
    private readonly prisma: PrismaService,
    @Optional() projectAuth?: ProjectAuthorizationService,
  ) {
    this.projectAuth = projectAuth ?? new ProjectAuthorizationService(this.prisma);
  }

  /**
   * Lists all projects owned by or accessible to the user.
   */
  async listUserProjects(userId: string) {
    return this.prisma.project.findMany({
      where: { ownerId: userId },
      include: {
        _count: {
          select: {
            incidents: true,
            apiKeys: true,
            alertRules: true,
          },
        },
        githubInstallation: {
          select: {
            installationId: true,
            accountLogin: true,
            accountAvatar: true,
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    });
  }

  /**
   * Retrieves single project details.
   */
  async getProjectById(projectId: string, userId: string) {
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      include: {
        apiKeys: {
          select: {
            id: true,
            name: true,
            prefix: true,
            rateLimit: true,
            lastUsedAt: true,
            createdAt: true,
          },
          orderBy: { createdAt: 'desc' },
        },
        githubInstallation: true,
        _count: {
          select: {
            incidents: true,
            alertRules: true,
          },
        },
      },
    });

    if (!project) {
      throw new NotFoundException(`Project with ID "${projectId}" not found.`);
    }

    this.projectAuth.assertOwner(
      project.ownerId,
      userId,
      'You do not have permission to view this project.',
    );

    return project;
  }

  /**
   * Creates a new project with a unique slug and provisions an initial API key.
   */
  async createProject(userId: string, dto: CreateProjectDto) {
    let slug = dto.slug?.trim().toLowerCase();

    if (slug === 'default' || slug === 'default-project') {
      throw new BadRequestException(
        'Project slugs "default" and "default-project" are reserved.',
      );
    }

    if (!slug) {
      const baseSlug = dto.name
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
      slug = `${baseSlug || 'project'}-${Date.now().toString(36).slice(-4)}`;
    }

    // Check slug collision
    const existing = await this.prisma.project.findUnique({
      where: { slug },
    });
    if (existing) {
      slug = `${slug}-${Math.random().toString(36).substring(2, 6)}`;
    }

    const project = await this.prisma.project.create({
      data: {
        name: dto.name.trim(),
        slug,
        ownerId: userId,
      },
    });

    // Auto-generate initial ingestion API key
    const { rawKey, keyHash, prefix } = generateApiKey();
    const apiKey = await this.prisma.apiKey.create({
      data: {
        projectId: project.id,
        name: 'Default Ingestion Key',
        keyHash,
        prefix,
      },
    });

    this.logger.log(`Created new project "${project.name}" (${project.slug}) for user ${userId}`);

    return {
      project,
      defaultApiKey: rawKey,
      apiKey: {
        id: apiKey.id,
        name: apiKey.name,
        prefix: apiKey.prefix,
        rateLimit: apiKey.rateLimit,
        createdAt: apiKey.createdAt,
      },
    };
  }

  /**
   * Deletes a project.
   */
  async deleteProject(projectId: string, userId: string) {
    const project = await this.projectAuth.verifyProjectOwnership(
      projectId,
      userId,
      'You do not have permission to delete this project.',
    );

    // Verify user has more than 1 project
    const count = await this.prisma.project.count({
      where: { ownerId: userId },
    });

    if (count <= 1) {
      throw new BadRequestException('You cannot delete your only project.');
    }

    await this.prisma.project.delete({
      where: { id: projectId },
    });

    this.logger.log(`Deleted project "${project.name}" (${projectId}) by user ${userId}`);

    return { success: true, message: `Project "${project.name}" deleted.` };
  }

  /**
   * Lists active API keys for a project.
   */
  async listApiKeys(projectId: string, userId: string) {
    await this.verifyProjectOwnership(projectId, userId);

    return this.prisma.apiKey.findMany({
      where: { projectId },
      select: {
        id: true,
        name: true,
        prefix: true,
        rateLimit: true,
        lastUsedAt: true,
        createdAt: true,
        projectId: true,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  /**
   * Generates a new secret API key (`tp_live_<32_random_hex>`) and stores only its SHA-256 hash.
   */
  async createApiKey(projectId: string, userId: string, dto: CreateApiKeyDto) {
    await this.verifyProjectOwnership(projectId, userId);

    const { rawKey, keyHash, prefix } = generateApiKey();

    const apiKey = await this.prisma.apiKey.create({
      data: {
        name: dto.name.trim(),
        prefix,
        keyHash,
        rateLimit: dto.rateLimit || 1000,
        projectId,
      },
    });

    this.logger.log(`Generated new API key "${apiKey.name}" (${prefix}) for project ${projectId}`);

    return {
      id: apiKey.id,
      name: apiKey.name,
      prefix: apiKey.prefix,
      key: rawKey, // ONLY time the plaintext token is revealed
      rateLimit: apiKey.rateLimit,
      createdAt: apiKey.createdAt,
      projectId: apiKey.projectId,
    };
  }

  /**
   * Revokes/deletes an API key.
   */
  async revokeApiKey(projectId: string, keyId: string, userId: string) {
    await this.verifyProjectOwnership(projectId, userId);

    const key = await this.prisma.apiKey.findFirst({
      where: { id: keyId, projectId },
    });

    if (!key) {
      throw new NotFoundException(`API key with ID "${keyId}" not found in project.`);
    }

    await this.prisma.apiKey.delete({
      where: { id: keyId },
    });

    this.logger.log(`Revoked API key ${keyId} (${key.prefix}) in project ${projectId}`);

    return { success: true, message: `API key "${key.name}" revoked.` };
  }

  private async verifyProjectOwnership(projectId: string, userId: string) {
    return this.projectAuth.verifyProjectOwnership(
      projectId,
      userId,
      'You do not have permission to manage this project.',
    );
  }
}
