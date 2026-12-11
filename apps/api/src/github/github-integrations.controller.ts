import {
  Controller,
  Get,
  Post,
  Put,
  Body,
  Param,
  Query,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  Logger,
  UseGuards,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { GithubAppService } from './github-app.service';
import { GithubService } from './github.service';
import { GithubTargetContext } from './github.types';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';

export interface InstallCallbackDto {
  installationId: number;
  projectId?: string;
  state?: string;
}

export interface LinkRepoDto {
  projectId: string;
  repoOwner: string;
  repoName: string;
  defaultBranch?: string;
}

export interface DisconnectRepoDto {
  projectId: string;
}

@Controller(['integrations/github', 'v1/integrations/github'])
@UseGuards(JwtAuthGuard)
export class GithubIntegrationsController {
  private readonly logger = new Logger(GithubIntegrationsController.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly githubAppService: GithubAppService,
    private readonly githubService: GithubService,
  ) {}

  /**
   * Resolves a project owned by `userId`. When `projectId` is omitted, selects
   * the user's earliest owned project without ever falling back globally.
   */
  private async resolveOwnedProject(userId: string, projectId?: string) {
    if (projectId) {
      const project = await this.prisma.project.findUnique({
        where: { id: projectId },
      });

      if (!project) {
        throw new NotFoundException(`Project with ID "${projectId}" not found.`);
      }

      if (project.ownerId !== userId) {
        throw new ForbiddenException(
          'You do not have permission to manage this project.',
        );
      }

      return project;
    }

    return this.prisma.project.findFirst({
      where: { ownerId: userId },
      orderBy: { createdAt: 'asc' },
    });
  }

  /**
   * Resolves an owned project along with its GitHub App installation record.
   */
  private async resolveOwnedProjectWithInstallation(
    userId: string,
    projectId?: string,
  ) {
    if (projectId) {
      const project = await this.prisma.project.findUnique({
        where: { id: projectId },
        include: { githubInstallation: true },
      });

      if (!project) {
        throw new NotFoundException(`Project with ID "${projectId}" not found.`);
      }

      if (project.ownerId !== userId) {
        throw new ForbiddenException(
          'You do not have permission to view this project.',
        );
      }

      return project;
    }

    return this.prisma.project.findFirst({
      where: { ownerId: userId },
      orderBy: { createdAt: 'asc' },
      include: { githubInstallation: true },
    });
  }

  /**
   * Builds a tenant-scoped GitHub API context using the project's installation token.
   */
  private async resolveProjectGithubContext(
    project: {
      githubInstallationId?: number | null;
      githubRepoOwner?: string | null;
      githubRepoName?: string | null;
      githubDefaultBranch?: string | null;
    },
    branchOverride?: string,
  ): Promise<GithubTargetContext> {
    const branch = branchOverride || project.githubDefaultBranch || 'main';
    const owner = project.githubRepoOwner || undefined;
    const repo = project.githubRepoName || undefined;

    if (project.githubInstallationId && this.githubAppService.isAppConfigured()) {
      const token = await this.githubAppService.getInstallationAccessToken(
        project.githubInstallationId,
      );
      return { token, owner, repo, branch };
    }

    // Only allow static PAT fallback if project has no installationId attached
    if (!project.githubInstallationId && this.githubService.isConfigured()) {
      return { owner, repo, branch };
    }

    return { owner, repo, branch };
  }

  /**
   * Retrieves GitHub integration status for an owned project.
   */
  @Get('status')
  async getStatus(
    @CurrentUser() user: any,
    @Query('projectId') projectId?: string,
  ) {
    const isAppConfigured = this.githubAppService.isAppConfigured();
    const isPatConfigured = this.githubService.isConfigured();

    const project = await this.resolveOwnedProjectWithInstallation(
      user.id,
      projectId,
    );

    const installUrl = isAppConfigured
      ? this.githubAppService.getInstallUrl(project?.id)
      : null;

    return {
      isAppConfigured,
      isPatConfigured,
      appSlug: isAppConfigured ? this.githubAppService.getAppSlug() : null,
      installUrl,
      project: project
        ? {
            id: project.id,
            name: project.name,
            slug: project.slug,
            githubRepoOwner: project.githubRepoOwner,
            githubRepoName: project.githubRepoName,
            githubDefaultBranch: project.githubDefaultBranch || 'main',
            githubInstallation: project.githubInstallation
              ? {
                  installationId: project.githubInstallation.installationId,
                  accountLogin: project.githubInstallation.accountLogin,
                  accountType: project.githubInstallation.accountType,
                  accountAvatar: project.githubInstallation.accountAvatar,
                }
              : null,
          }
        : null,
    };
  }

  /**
   * Callback handler when a user completes the GitHub App installation flow on GitHub.
   * Validates project ownership via `projectId` / `state` before linking the installation.
   */
  @Post('install')
  async handleInstallation(
    @CurrentUser() user: any,
    @Body() body: InstallCallbackDto,
  ) {
    const installationId = Number(body.installationId);
    if (!installationId || isNaN(installationId)) {
      throw new BadRequestException('A valid numerical installationId is required.');
    }

    if (!this.githubAppService.isAppConfigured()) {
      throw new BadRequestException(
        'GitHub App is not configured on the server.',
      );
    }

    const bodyProjectId = body.projectId?.trim();
    const stateProjectId = body.state?.trim();

    if (bodyProjectId && stateProjectId && bodyProjectId !== stateProjectId) {
      throw new BadRequestException('Mismatched projectId and state parameter.');
    }

    const requestedProjectId = bodyProjectId || stateProjectId || undefined;
    const targetProject = await this.resolveOwnedProject(
      user.id,
      requestedProjectId,
    );

    if (!targetProject) {
      throw new NotFoundException(
        'No project found for the authenticated user to link this GitHub installation.',
      );
    }

    // Query installation details from GitHub using App JWT
    const details = await this.githubAppService.getInstallationDetails(installationId);

    // Upsert installation in PostgreSQL
    const installation = await this.prisma.githubInstallation.upsert({
      where: { installationId },
      create: {
        installationId,
        accountLogin: details.accountLogin,
        accountType: details.accountType,
        accountAvatar: details.accountAvatar,
      },
      update: {
        accountLogin: details.accountLogin,
        accountType: details.accountType,
        accountAvatar: details.accountAvatar,
      },
    });

    const linkedProject = await this.prisma.project.update({
      where: { id: targetProject.id },
      data: {
        githubInstallationId: installationId,
      },
    });

    // Fetch granted repositories so user can pick from dropdown
    const repositories = await this.githubAppService.getInstallationRepositories(installationId);

    this.logger.log(
      `Saved GitHub App installation #${installationId} for @${details.accountLogin} on project ${targetProject.id} (${repositories.length} repos available).`,
    );

    return {
      installation,
      repositories,
      project: linkedProject,
    };
  }

  /**
   * Lists repositories granted by the user for an owned installation ID or project.
   */
  @Get('repositories')
  async getRepositories(
    @CurrentUser() user: any,
    @Query('installationId') installationIdParam?: string,
    @Query('projectId') projectId?: string,
  ) {
    let installationId: number | null = installationIdParam
      ? Number(installationIdParam)
      : null;

    if (installationIdParam && (!installationId || isNaN(installationId))) {
      throw new BadRequestException('A valid numerical installationId is required.');
    }

    if (projectId) {
      const project = await this.resolveOwnedProject(user.id, projectId);
      if (!project) {
        throw new NotFoundException(`Project with ID "${projectId}" not found.`);
      }

      if (installationId) {
        if (project.githubInstallationId !== installationId) {
          const ownedProjectWithInstall = await this.prisma.project.findFirst({
            where: { ownerId: user.id, githubInstallationId: installationId },
            select: { id: true },
          });
          if (!ownedProjectWithInstall) {
            throw new ForbiddenException(
              'You do not have permission to access this GitHub App installation.',
            );
          }
        }
      } else {
        installationId = project.githubInstallationId || null;
      }
    } else if (installationId) {
      const ownedProjectWithInstall = await this.prisma.project.findFirst({
        where: { ownerId: user.id, githubInstallationId: installationId },
        select: { id: true },
      });
      if (!ownedProjectWithInstall) {
        throw new ForbiddenException(
          'You do not have permission to access this GitHub App installation.',
        );
      }
    } else {
      const ownedProjectWithInstall = await this.prisma.project.findFirst({
        where: { ownerId: user.id, githubInstallationId: { not: null } },
        orderBy: { createdAt: 'asc' },
        select: { githubInstallationId: true },
      });
      installationId = ownedProjectWithInstall?.githubInstallationId || null;
    }

    if (!installationId) {
      return {
        repositories: [],
        message: 'No GitHub App installation found.',
      };
    }

    const repositories = await this.githubAppService.getInstallationRepositories(installationId);
    return {
      installationId,
      repositories,
    };
  }

  /**
   * Links a selected repository and default branch to an owned project.
   */
  @Put('link-repo')
  async linkRepository(
    @CurrentUser() user: any,
    @Body() body: LinkRepoDto,
  ) {
    const { projectId, repoOwner, repoName } = body;
    if (!projectId || !repoOwner || !repoName) {
      throw new BadRequestException('projectId, repoOwner, and repoName are required.');
    }

    const project = await this.resolveOwnedProject(user.id, projectId);
    if (!project) {
      throw new NotFoundException(`Project with ID "${projectId}" not found.`);
    }

    const defaultBranch = body.defaultBranch?.trim() || 'main';

    const updated = await this.prisma.project.update({
      where: { id: project.id },
      data: {
        githubRepoOwner: repoOwner.trim(),
        githubRepoName: repoName.trim(),
        githubDefaultBranch: defaultBranch,
      },
      include: {
        githubInstallation: true,
      },
    });

    this.logger.log(
      `Linked project "${project.name}" (${project.id}) to GitHub repository ${repoOwner}/${repoName} (${defaultBranch}).`,
    );

    return updated;
  }

  /**
   * Lists recent commits on the linked repository & branch using the project's ephemeral installation token.
   */
  @Get('commits')
  async getCommits(
    @CurrentUser() user: any,
    @Query('projectId') projectId?: string,
    @Query('branch') branchParam?: string,
    @Query('limit') limitParam?: string,
  ) {
    const project = await this.resolveOwnedProject(user.id, projectId);
    if (!project) {
      throw new NotFoundException('No project found for the authenticated user.');
    }

    const branch = branchParam?.trim() || project.githubDefaultBranch || 'main';
    const limit = limitParam
      ? Math.min(Math.max(parseInt(limitParam, 10) || 15, 1), 50)
      : 15;

    if (!project.githubRepoOwner || !project.githubRepoName) {
      return {
        projectId: project.id,
        repository: null,
        branch,
        commits: [],
        message: 'No GitHub repository linked to this project.',
      };
    }

    const targetContext = await this.resolveProjectGithubContext(project, branch);

    if (
      !targetContext.token &&
      (project.githubInstallationId || !this.githubService.isConfigured())
    ) {
      return {
        projectId: project.id,
        repository: `${project.githubRepoOwner}/${project.githubRepoName}`,
        branch,
        commits: [],
        message: 'GitHub App installation is not connected for this project.',
      };
    }

    const commits = await this.githubService.getRecentCommits(
      { branch, limit },
      targetContext,
    );

    return {
      projectId: project.id,
      repository: `${project.githubRepoOwner}/${project.githubRepoName}`,
      branch,
      commits,
    };
  }

  /**
   * Retrieves commit details & changed-files summary for a specific commit SHA on the linked repository.
   */
  @Get('commits/:sha')
  async getCommitDetail(
    @CurrentUser() user: any,
    @Param('sha') sha: string,
    @Query('projectId') projectId?: string,
  ) {
    const project = await this.resolveOwnedProject(user.id, projectId);
    if (!project) {
      throw new NotFoundException('No project found for the authenticated user.');
    }

    if (!project.githubRepoOwner || !project.githubRepoName) {
      throw new BadRequestException('No GitHub repository linked to this project.');
    }

    const targetContext = await this.resolveProjectGithubContext(
      project,
      project.githubDefaultBranch || 'main',
    );

    if (
      !targetContext.token &&
      (project.githubInstallationId || !this.githubService.isConfigured())
    ) {
      throw new BadRequestException(
        'GitHub App installation is not connected for this project.',
      );
    }

    const detail = await this.githubService.getCommitDetails(sha, targetContext);
    if (!detail) {
      throw new NotFoundException(`Commit "${sha}" was not found.`);
    }

    return detail;
  }

  /**
   * Disconnects the GitHub repository and installation from an owned project.
   */
  @Post('disconnect')
  async disconnect(
    @CurrentUser() user: any,
    @Body() body: DisconnectRepoDto,
  ) {
    const { projectId } = body;
    if (!projectId) {
      throw new BadRequestException('projectId is required.');
    }

    const project = await this.resolveOwnedProject(user.id, projectId);
    if (!project) {
      throw new NotFoundException(`Project with ID "${projectId}" not found.`);
    }

    const updated = await this.prisma.project.update({
      where: { id: project.id },
      data: {
        githubInstallationId: null,
        githubRepoOwner: null,
        githubRepoName: null,
        githubDefaultBranch: 'main',
      },
    });

    this.logger.log(`Disconnected GitHub from project ${project.id}.`);
    return updated;
  }
}
