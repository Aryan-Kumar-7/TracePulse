import { Logger } from '@nestjs/common';
import { GithubAppService } from './github-app.service';
import { GithubTargetContext } from './github.types';

export interface ProjectGithubConfig {
  githubInstallationId?: number | null;
  githubRepoOwner?: string | null;
  githubRepoName?: string | null;
  githubDefaultBranch?: string | null;
}

/**
 * Resolves a tenant-scoped GitHub API context (`token`, `owner`, `repo`, `branch`)
 * for a project, minting an ephemeral GitHub App installation token when available.
 */
export async function resolveProjectGithubContext(
  githubAppService: Pick<
    GithubAppService,
    'isAppConfigured' | 'getInstallationAccessToken'
  >,
  project?: ProjectGithubConfig | null,
  options?: {
    branchOverride?: string;
    swallowTokenError?: boolean;
    logger?: Logger;
  },
): Promise<GithubTargetContext> {
  const branch =
    options?.branchOverride || project?.githubDefaultBranch || 'main';
  const owner = project?.githubRepoOwner || undefined;
  const repo = project?.githubRepoName || undefined;

  if (project?.githubInstallationId && githubAppService.isAppConfigured()) {
    try {
      const token = await githubAppService.getInstallationAccessToken(
        project.githubInstallationId,
      );
      return { token, owner, repo, branch };
    } catch (err: any) {
      if (!options?.swallowTokenError) {
        throw err;
      }
      options.logger?.warn(
        `Failed to mint GitHub App installation token for installation ${project.githubInstallationId}: ${err?.message || err}. Falling back to default credentials.`,
      );
    }
  }

  return { owner, repo, branch };
}
