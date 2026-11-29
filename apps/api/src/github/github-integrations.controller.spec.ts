import { describe, it, expect, beforeEach, vi } from 'vitest';
import { GithubIntegrationsController } from './github-integrations.controller';

describe('GithubIntegrationsController', () => {
  let controller: GithubIntegrationsController;
  let mockPrisma: any;
  let mockGithubAppService: any;
  let mockGithubService: any;

  beforeEach(() => {
    mockPrisma = {
      project: {
        findUnique: vi.fn(),
        findFirst: vi.fn(),
        update: vi.fn(),
      },
      githubInstallation: {
        upsert: vi.fn(),
        findFirst: vi.fn(),
      },
    };

    mockGithubAppService = {
      isAppConfigured: vi.fn().mockReturnValue(true),
      getAppSlug: vi.fn().mockReturnValue('tracepulse-apm'),
      getInstallUrl: vi.fn().mockReturnValue('https://github.com/apps/tracepulse-apm/installations/new?state=proj-1'),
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
          defaultBranch: 'main',
        },
      ]),
    };

    mockGithubService = {
      isConfigured: vi.fn().mockReturnValue(false),
    };

    controller = new GithubIntegrationsController(
      mockPrisma,
      mockGithubAppService,
      mockGithubService,
    );
  });

  it('getStatus returns configuration state and install URL', async () => {
    mockPrisma.project.findFirst.mockResolvedValue({
      id: 'proj-1',
      name: 'TracePulse Core',
      slug: 'default',
      githubRepoOwner: 'AcmeCorp',
      githubRepoName: 'backend-api',
      githubInstallation: {
        installationId: 9999,
        accountLogin: 'AcmeCorp',
        accountType: 'Organization',
      },
    });

    const status = await controller.getStatus();

    expect(status.isAppConfigured).toBe(true);
    expect(status.appSlug).toBe('tracepulse-apm');
    expect(status.installUrl).toContain('tracepulse-apm');
    expect(status.project?.githubRepoName).toBe('backend-api');
  });

  it('handleInstallation saves installation and returns granted repositories', async () => {
    mockPrisma.githubInstallation.upsert.mockResolvedValue({
      installationId: 9999,
      accountLogin: 'AcmeCorp',
    });
    mockPrisma.project.update.mockResolvedValue({
      id: 'proj-1',
      githubInstallationId: 9999,
    });

    const result = await controller.handleInstallation({
      installationId: 9999,
      projectId: 'proj-1',
    });

    expect(mockPrisma.githubInstallation.upsert).toHaveBeenCalledTimes(1);
    expect(mockPrisma.project.update).toHaveBeenCalledTimes(1);
    expect(result.repositories).toHaveLength(1);
    expect(result.repositories[0].name).toBe('backend-api');
  });

  it('linkRepository saves selected repository on project', async () => {
    mockPrisma.project.findUnique.mockResolvedValue({ id: 'proj-1', name: 'Core' });
    mockPrisma.project.update.mockResolvedValue({
      id: 'proj-1',
      githubRepoOwner: 'AcmeCorp',
      githubRepoName: 'backend-api',
    });

    const result = await controller.linkRepository({
      projectId: 'proj-1',
      repoOwner: 'AcmeCorp',
      repoName: 'backend-api',
    });

    expect(mockPrisma.project.update).toHaveBeenCalledWith({
      where: { id: 'proj-1' },
      data: {
        githubRepoOwner: 'AcmeCorp',
        githubRepoName: 'backend-api',
      },
      include: {
        githubInstallation: true,
      },
    });
    expect(result.githubRepoName).toBe('backend-api');
  });

  it('disconnect clears GitHub repository and installation from project', async () => {
    mockPrisma.project.update.mockResolvedValue({
      id: 'proj-1',
      githubInstallationId: null,
      githubRepoOwner: null,
      githubRepoName: null,
    });

    const result = await controller.disconnect({ projectId: 'proj-1' });

    expect(mockPrisma.project.update).toHaveBeenCalledWith({
      where: { id: 'proj-1' },
      data: {
        githubInstallationId: null,
        githubRepoOwner: null,
        githubRepoName: null,
      },
    });
    expect(result.githubInstallationId).toBeNull();
  });
});
