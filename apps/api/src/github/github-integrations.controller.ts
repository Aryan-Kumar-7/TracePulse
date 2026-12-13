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
  UnauthorizedException,
  Logger,
  Optional,
  UseGuards,
} from '@nestjs/common';
import * as crypto from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { CryptoService } from '../common/crypto.service';
import { ProjectAuthorizationService } from '../common/project-authorization.service';
import { GithubAppService } from './github-app.service';
import { GithubService } from './github.service';
import { resolveProjectGithubContext } from './github-context.util';
import { GithubTargetContext } from './github.types';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { CurrentUser } from '../auth/current-user.decorator';
import {
  DisconnectRepoDto,
  InstallCallbackDto,
  LinkRepoDto,
} from './dto/github-integrations.dto';

export { DisconnectRepoDto, InstallCallbackDto, LinkRepoDto };

const GITHUB_INSTALL_STATE_PREFIX = 'github:install:state:';
const GITHUB_INSTALL_STATE_TTL_SECONDS = 600;

@Controller(['integrations/github', 'v1/integrations/github'])
@UseGuards(JwtAuthGuard, RolesGuard)
export class GithubIntegrationsController {
  private readonly logger = new Logger(GithubIntegrationsController.name);
  private readonly projectAuth: ProjectAuthorizationService;
  private readonly cryptoService: CryptoService;

  constructor(
    private readonly prisma: PrismaService,
    private readonly githubAppService: GithubAppService,
    private readonly githubService: GithubService,
    @Optional() projectAuth?: ProjectAuthorizationService,
    @Optional() private readonly redisService?: RedisService,
    @Optional() cryptoService?: CryptoService,
  ) {
    this.projectAuth = projectAuth ?? new ProjectAuthorizationService(this.prisma);
    this.cryptoService = cryptoService ?? new CryptoService();
  }

  private async resolveOwnedProject(userId: string, projectId?: string) {
    return this.projectAuth.resolveOwnedProject(userId, projectId, {
      forbiddenMessage: 'You do not have permission to manage this project.',
    });
  }

  private async resolveOwnedProjectWithInstallation(
    userId: string,
    projectId?: string,
  ) {
    return this.projectAuth.resolveOwnedProject(userId, projectId, {
      include: { githubInstallation: true },
      forbiddenMessage: 'You do not have permission to view this project.',
    });
  }

  private async resolveGithubContext(
    project: {
      githubInstallationId?: number | null;
      githubRepoOwner?: string | null;
      githubRepoName?: string | null;
      githubDefaultBranch?: string | null;
    },
    branchOverride?: string,
  ): Promise<GithubTargetContext> {
    return resolveProjectGithubContext(this.githubAppService, project, {
      branchOverride,
    });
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

    let installUrl: string | null = null;
    if (isAppConfigured) {
      if (project && this.redisService) {
        const nonce = crypto.randomBytes(24).toString('hex');
        await this.redisService.setWithTtl(
          `${GITHUB_INSTALL_STATE_PREFIX}${nonce}`,
          JSON.stringify({ userId: user.id, projectId: project.id }),
          GITHUB_INSTALL_STATE_TTL_SECONDS,
        );
        const signedState = `${nonce}.${this.cryptoService.signNonce(nonce)}`;
        installUrl = this.githubAppService.getInstallUrl(signedState);
      } else if (!project) {
        installUrl = this.githubAppService.getInstallUrl();
      }
    }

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
   * Validates HMAC-signed single-use state bound to `(userId, projectId)` and verifies
   * installation ownership before linking.
   */
  @Post('install')
  @Roles('ADMIN', 'MEMBER')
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
    const rawState = body.state?.trim();

    if (!rawState || !this.redisService) {
      throw new UnauthorizedException(
        'Missing or unverifiable GitHub App installation state. Please restart installation from Settings.',
      );
    }

    const nonce = this.cryptoService.verifySignedState(rawState, 'GitHub');
    const storedRaw = await this.redisService.getAndDelete(
      `${GITHUB_INSTALL_STATE_PREFIX}${nonce}`,
    );

    if (!storedRaw) {
      throw new UnauthorizedException(
        'GitHub App installation session expired or already used. Please restart installation from Settings.',
      );
    }

    let parsedState: { userId?: string; projectId?: string };
    try {
      parsedState = JSON.parse(storedRaw);
    } catch {
      throw new UnauthorizedException('Corrupted GitHub installation state payload.');
    }

    if (!parsedState?.userId || !parsedState?.projectId) {
      throw new UnauthorizedException('Invalid GitHub installation state payload.');
    }

    if (parsedState.userId !== user.id) {
      throw new ForbiddenException(
        'GitHub App installation state does not belong to the authenticated user.',
      );
    }

    if (bodyProjectId && bodyProjectId !== parsedState.projectId) {
      throw new BadRequestException('Mismatched projectId and state parameter.');
    }

    const targetProject = await this.resolveOwnedProject(
      user.id,
      parsedState.projectId,
    );

    if (!targetProject) {
      throw new NotFoundException(
        'No project found for the authenticated user to link this GitHub installation.',
      );
    }

    // Prevent hijacking a GitHub App installation already bound to another tenant
    const existingOtherOwnerProject = await this.prisma.project.findFirst({
      where: {
        githubInstallationId: installationId,
        ownerId: { not: user.id },
      },
      select: { id: true },
    });
    if (existingOtherOwnerProject) {
      throw new ForbiddenException(
        'This GitHub App installation is already linked to another account.',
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
  @Roles('ADMIN', 'MEMBER')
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

    const targetContext = await this.resolveGithubContext(project, branch);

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

    const targetContext = await this.resolveGithubContext(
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
  @Roles('ADMIN', 'MEMBER')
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
