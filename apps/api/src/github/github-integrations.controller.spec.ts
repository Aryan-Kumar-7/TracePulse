import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ForbiddenException, BadRequestException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { GithubIntegrationsController } from './github-integrations.controller';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';

describe('GithubIntegrationsController', () => {
  let controller: GithubIntegrationsController;
  let mockPrisma: any;
  let mockGithubAppService: any;
  let mockGithubService: any;

  const user1 = { id: 'user-1', email: 'alice@example.com' };

  beforeEach(() => {
    mockPrisma = {
      project: {
        findUnique: vi.fn(),
        findFirst: vi.fn(),
        update: vi.fn(),
      },
      githubInstallation: {
        upsert: vi.fn(),
      },
    };

    mockGithubAppService = {
      isAppConfigured: vi.fn().mockReturnValue(true),
      getAppSlug: vi.fn().mockReturnValue('tracepulse-apm'),
      getInstallUrl: vi
        .fn()
        .mockReturnValue(
          'https://github.com/apps/tracepulse-apm/installations/new?state=proj-1',
        ),
      getInstallationAccessToken: vi.fn().mockResolvedValue('ghs_ephemeral_token'),
      getInstallationDetails: vi.fn().mockResolvedValue({
        id: 9999,
        accountLogin: 'AcmeCorp',
        accountType: 'Organization',
        accountAvatar: 'https://avatar.url',
      }),
      getInstallationRepositories: vi.fn().mockResolvedValue([
        {
          id: 1,
          name: 'backend-api',
          fullName: 'AcmeCorp/backend-api',
          owner: 'AcmeCorp',
          private: true,
          htmlUrl: 'https://github.com/AcmeCorp/backend-api',
          defaultBranch: 'develop',
        },
      ]),
    };

    mockGithubService = {
      isConfigured: vi.fn().mockReturnValue(false),
      getRecentCommits: vi.fn().mockResolvedValue([
        {
          sha: 'abc1234567890',
          shortSha: 'abc1234',
          message: 'fix: pool timeout',
          authorName: 'Alice',
          authorLogin: 'alice',
          pushedAt: '2026-12-11T10:00:00Z',
          url: 'https://github.com/AcmeCorp/backend-api/commit/abc1234567890',
        },
      ]),
      getCommitDetails: vi.fn().mockResolvedValue({
        sha: 'abc1234567890',
        shortSha: 'abc1234',
        message: 'fix: pool timeout',
        authorName: 'Alice',
        pushedAt: '2026-12-11T10:00:00Z',
        url: 'https://github.com/AcmeCorp/backend-api/commit/abc1234567890',
        files: [{ filename: 'src/db.ts', status: 'modified', additions: 4, deletions: 1, changes: 5 }],
      }),
    };

    controller = new GithubIntegrationsController(
      mockPrisma,
      mockGithubAppService,
      mockGithubService,
    );
  });

  it('is protected by JwtAuthGuard', () => {
    const guards = Reflect.getMetadata(GUARDS_METADATA, GithubIntegrationsController);
    expect(guards).toContain(JwtAuthGuard);
  });

  it('getStatus scopes default project lookup to authenticated user and returns githubDefaultBranch', async () => {
    mockPrisma.project.findFirst.mockResolvedValue({
      id: 'proj-1',
      name: 'TracePulse Core',
      slug: 'default',
      ownerId: 'user-1',
      githubRepoOwner: 'AcmeCorp',
      githubRepoName: 'backend-api',
      githubDefaultBranch: 'develop',
      githubInstallation: {
        installationId: 9999,
        accountLogin: 'AcmeCorp',
        accountType: 'Organization',
      },
    });

    const status = await controller.getStatus(user1);

    expect(mockPrisma.project.findFirst).toHaveBeenCalledWith({
      where: { ownerId: 'user-1' },
      orderBy: { createdAt: 'asc' },
      include: { githubInstallation: true },
    });
    expect(status.isAppConfigured).toBe(true);
    expect(status.appSlug).toBe('tracepulse-apm');
    expect(status.installUrl).toContain('tracepulse-apm');
    expect(status.project?.githubRepoName).toBe('backend-api');
    expect(status.project?.githubDefaultBranch).toBe('develop');
  });

  it('getStatus rejects access to a project owned by another user', async () => {
    mockPrisma.project.findUnique.mockResolvedValue({
      id: 'proj-other',
      ownerId: 'user-2',
    });

    await expect(controller.getStatus(user1, 'proj-other')).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('handleInstallation validates state ownership and links installation to owned project', async () => {
    mockPrisma.project.findUnique.mockResolvedValue({
      id: 'proj-1',
      ownerId: 'user-1',
    });
    mockPrisma.githubInstallation.upsert.mockResolvedValue({
      installationId: 9999,
      accountLogin: 'AcmeCorp',
    });
    mockPrisma.project.update.mockResolvedValue({
      id: 'proj-1',
      githubInstallationId: 9999,
    });

    const result = await controller.handleInstallation(user1, {
      installationId: 9999,
      state: 'proj-1',
    });

    expect(mockPrisma.githubInstallation.upsert).toHaveBeenCalledTimes(1);
    expect(mockPrisma.project.update).toHaveBeenCalledWith({
      where: { id: 'proj-1' },
      data: { githubInstallationId: 9999 },
    });
    expect(result.repositories).toHaveLength(1);
    expect(result.repositories[0].name).toBe('backend-api');
  });

  it('handleInstallation rejects state pointing to another user project', async () => {
    mockPrisma.project.findUnique.mockResolvedValue({
      id: 'proj-other',
      ownerId: 'user-2',
    });

    await expect(
      controller.handleInstallation(user1, {
        installationId: 9999,
        state: 'proj-other',
      }),
    ).rejects.toThrow(ForbiddenException);
    expect(mockPrisma.githubInstallation.upsert).not.toHaveBeenCalled();
  });

  it('handleInstallation rejects mismatched projectId and state', async () => {
    await expect(
      controller.handleInstallation(user1, {
        installationId: 9999,
        projectId: 'proj-1',
        state: 'proj-2',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('getRepositories rejects unowned installationId without falling back globally', async () => {
    mockPrisma.project.findFirst.mockResolvedValue(null);

    await expect(
      controller.getRepositories(user1, '77777', undefined),
    ).rejects.toThrow(ForbiddenException);
  });

  it('linkRepository saves selected repository and defaultBranch on owned project', async () => {
    mockPrisma.project.findUnique.mockResolvedValue({
      id: 'proj-1',
      name: 'Core',
      ownerId: 'user-1',
    });
    mockPrisma.project.update.mockResolvedValue({
      id: 'proj-1',
      githubRepoOwner: 'AcmeCorp',
      githubRepoName: 'backend-api',
      githubDefaultBranch: 'develop',
    });

    const result = await controller.linkRepository(user1, {
      projectId: 'proj-1',
      repoOwner: 'AcmeCorp',
      repoName: 'backend-api',
      defaultBranch: 'develop',
    });

    expect(mockPrisma.project.update).toHaveBeenCalledWith({
      where: { id: 'proj-1' },
      data: {
        githubRepoOwner: 'AcmeCorp',
        githubRepoName: 'backend-api',
        githubDefaultBranch: 'develop',
      },
      include: {
        githubInstallation: true,
      },
    });
    expect(result.githubRepoName).toBe('backend-api');
    expect(result.githubDefaultBranch).toBe('develop');
  });

  it('getCommits fetches recent commits using installation token and project default branch', async () => {
    mockPrisma.project.findUnique.mockResolvedValue({
      id: 'proj-1',
      ownerId: 'user-1',
      githubInstallationId: 9999,
      githubRepoOwner: 'AcmeCorp',
      githubRepoName: 'backend-api',
      githubDefaultBranch: 'develop',
    });

    const res = await controller.getCommits(user1, 'proj-1');

    expect(mockGithubAppService.getInstallationAccessToken).toHaveBeenCalledWith(9999);
    expect(mockGithubService.getRecentCommits).toHaveBeenCalledWith(
      { branch: 'develop', limit: 15 },
      {
        token: 'ghs_ephemeral_token',
        owner: 'AcmeCorp',
        repo: 'backend-api',
        branch: 'develop',
      },
    );
    expect(res.branch).toBe('develop');
    expect(res.commits).toHaveLength(1);
    expect(res.commits[0].shortSha).toBe('abc1234');
  });

  it('getCommitDetail returns changed files summary for owned project', async () => {
    mockPrisma.project.findUnique.mockResolvedValue({
      id: 'proj-1',
      ownerId: 'user-1',
      githubInstallationId: 9999,
      githubRepoOwner: 'AcmeCorp',
      githubRepoName: 'backend-api',
      githubDefaultBranch: 'main',
    });

    const detail = await controller.getCommitDetail(user1, 'abc1234567890', 'proj-1');
    expect(mockGithubService.getCommitDetails).toHaveBeenCalledWith('abc1234567890', {
      token: 'ghs_ephemeral_token',
      owner: 'AcmeCorp',
      repo: 'backend-api',
      branch: 'main',
    });
    expect(detail.files).toHaveLength(1);
  });

  it('disconnect clears GitHub repository and installation from owned project', async () => {
    mockPrisma.project.findUnique.mockResolvedValue({
      id: 'proj-1',
      ownerId: 'user-1',
    });
    mockPrisma.project.update.mockResolvedValue({
      id: 'proj-1',
      githubInstallationId: null,
      githubRepoOwner: null,
      githubRepoName: null,
      githubDefaultBranch: 'main',
    });

    const result = await controller.disconnect(user1, { projectId: 'proj-1' });

    expect(mockPrisma.project.update).toHaveBeenCalledWith({
      where: { id: 'proj-1' },
      data: {
        githubInstallationId: null,
        githubRepoOwner: null,
        githubRepoName: null,
        githubDefaultBranch: 'main',
      },
    });
    expect(result.githubInstallationId).toBeNull();
  });
});
