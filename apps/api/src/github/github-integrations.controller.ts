import {
  Controller,
  Get,
  Post,
  Put,
  Body,
  Query,
  BadRequestException,
  NotFoundException,
  Logger,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { GithubAppService } from './github-app.service';
import { GithubService } from './github.service';

export interface InstallCallbackDto {
  installationId: number;
  projectId?: string;
}

export interface LinkRepoDto {
  projectId: string;
  repoOwner: string;
  repoName: string;
}

export interface DisconnectRepoDto {
  projectId: string;
}

@Controller(['integrations/github', 'v1/integrations/github'])
export class GithubIntegrationsController {
  private readonly logger = new Logger(GithubIntegrationsController.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly githubAppService: GithubAppService,
    private readonly githubService: GithubService,
  ) {}

  /**
   * Retrieves GitHub integration status for a specific project or the default project.
   */
  @Get('status')
  async getStatus(@Query('projectId') projectId?: string) {
    const isAppConfigured = this.githubAppService.isAppConfigured();
    const isPatConfigured = this.githubService.isConfigured();

    let project = projectId
      ? await this.prisma.project.findUnique({
          where: { id: projectId },
          include: { githubInstallation: true },
        })
      : await this.prisma.project.findFirst({
          include: { githubInstallation: true },
        });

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
   * Upserts the installation entity and optionally attaches it to the project.
   */
  @Post('install')
  async handleInstallation(@Body() body: InstallCallbackDto) {
    const installationId = Number(body.installationId);
    if (!installationId || isNaN(installationId)) {
      throw new BadRequestException('A valid numerical installationId is required.');
    }

    if (!this.githubAppService.isAppConfigured()) {
      throw new BadRequestException(
        'GitHub App is not configured on the server. Set GITHUB_APP_ID and GITHUB_APP_PRIVATE_KEY.',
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

    // If projectId provided, link it to the project
    let linkedProject = null;
    let targetProjectId = body.projectId;

    if (!targetProjectId) {
      const defaultProject = await this.prisma.project.findFirst();
      targetProjectId = defaultProject?.id;
    }

    if (targetProjectId) {
      linkedProject = await this.prisma.project.update({
        where: { id: targetProjectId },
        data: {
          githubInstallationId: installationId,
        },
      });
    }

    // Fetch granted repositories so user can pick from dropdown
    const repositories = await this.githubAppService.getInstallationRepositories(installationId);

    this.logger.log(
      `Saved GitHub App installation #${installationId} for @${details.accountLogin} (${repositories.length} repos available).`,
    );

    return {
      installation,
      repositories,
      project: linkedProject,
    };
  }

  /**
   * Lists repositories granted by the user for an installation ID or project.
   */
  @Get('repositories')
  async getRepositories(
    @Query('installationId') installationIdParam?: string,
    @Query('projectId') projectId?: string,
  ) {
    let installationId = installationIdParam ? Number(installationIdParam) : null;

    if (!installationId && projectId) {
      const project = await this.prisma.project.findUnique({
        where: { id: projectId },
      });
      installationId = project?.githubInstallationId || null;
    }

    if (!installationId) {
      // Check if there is any installed GitHub App
      const firstInstallation = await this.prisma.githubInstallation.findFirst();
      installationId = firstInstallation?.installationId || null;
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
   * Links a selected repository to the project.
   */
  @Put('link-repo')
  async linkRepository(@Body() body: LinkRepoDto) {
    const { projectId, repoOwner, repoName } = body;
    if (!projectId || !repoOwner || !repoName) {
      throw new BadRequestException('projectId, repoOwner, and repoName are required.');
    }

    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
    });

    if (!project) {
      throw new NotFoundException(`Project with ID "${projectId}" not found.`);
    }

    const updated = await this.prisma.project.update({
      where: { id: projectId },
      data: {
        githubRepoOwner: repoOwner,
        githubRepoName: repoName,
      },
      include: {
        githubInstallation: true,
      },
    });

    this.logger.log(
      `Linked project "${project.name}" (${project.id}) to GitHub repository ${repoOwner}/${repoName}.`,
    );

    return updated;
  }

  /**
   * Disconnects the GitHub repository and installation from the project.
   */
  @Post('disconnect')
  async disconnect(@Body() body: DisconnectRepoDto) {
    const { projectId } = body;
    if (!projectId) {
      throw new BadRequestException('projectId is required.');
    }

    const updated = await this.prisma.project.update({
      where: { id: projectId },
      data: {
        githubInstallationId: null,
        githubRepoOwner: null,
        githubRepoName: null,
      },
    });

    this.logger.log(`Disconnected GitHub from project ${projectId}.`);
    return updated;
  }
}
