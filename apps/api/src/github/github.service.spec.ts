import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { GithubService } from './github.service';

describe('GithubService', () => {
  let service: GithubService;
  let configService: ConfigService;
  const originalFetch = global.fetch;

  beforeEach(() => {
    configService = {
      get: vi.fn((key: string) => {
        if (key === 'GITHUB_TOKEN') return 'ghp_mock_token_12345';
        if (key === 'GITHUB_REPO_OWNER') return 'Aryan-Kumar-7';
        if (key === 'GITHUB_REPO_NAME') return 'TracePulse';
        if (key === 'GITHUB_API_BASE_URL') return 'https://api.github.com';
        return undefined;
      }),
    } as unknown as ConfigService;

    service = new GithubService(configService);
  });

  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('should report isConfigured as true when token is present', () => {
    expect(service.isConfigured()).toBe(true);
  });

  it('should report isConfigured as false when token is absent', () => {
    const unconfiguredConfig = {
      get: vi.fn(() => undefined),
    } as unknown as ConfigService;
    const unconfiguredService = new GithubService(unconfiguredConfig);
    expect(unconfiguredService.isConfigured()).toBe(false);
  });

  it('should query recent commits and return parsed summaries', async () => {
    const mockCommits = [
      {
        sha: 'abcd1234efgh5678',
        commit: {
          message: 'fix: handle database pool timeout in order service\n\nDetailed body',
          author: {
            name: 'Aryan Kumar',
            email: 'aryan@example.com',
            date: '2026-11-28T19:00:00Z',
          },
        },
        author: {
          login: 'Aryan-Kumar-7',
        },
        html_url: 'https://github.com/Aryan-Kumar-7/TracePulse/commit/abcd1234efgh5678',
      },
    ];

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: vi.fn().mockResolvedValue(mockCommits),
    } as any);

    const commits = await service.getRecentCommits();

    expect(commits).toHaveLength(1);
    expect(commits[0].sha).toBe('abcd1234efgh5678');
    expect(commits[0].shortSha).toBe('abcd123');
    expect(commits[0].message).toBe('fix: handle database pool timeout in order service');
    expect(commits[0].authorName).toBe('Aryan Kumar');
    expect(commits[0].url).toContain('abcd1234efgh5678');
  });

  it('should find suspect commit in 60m lookback window', async () => {
    const incidentTime = new Date('2026-11-28T19:30:00Z');
    const mockCommits = [
      {
        sha: 'commit_latest_123',
        commit: {
          message: 'feat: add aggressive db cache',
          author: {
            name: 'Aryan Kumar',
            date: '2026-11-28T19:15:00Z',
          },
        },
        html_url: 'https://github.com/Aryan-Kumar-7/TracePulse/commit/commit_latest_123',
      },
    ];

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: vi.fn().mockResolvedValue(mockCommits),
    } as any);

    const suspect = await service.findSuspectCommit(incidentTime, 60);

    expect(suspect).not.toBeNull();
    expect(suspect?.sha).toBe('commit_latest_123');
    expect(suspect?.shortSha).toBe('commit_');
    expect(suspect?.message).toBe('feat: add aggressive db cache');
  });

  it('should return null when no commits exist in the lookback window', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: vi.fn().mockResolvedValue([]),
    } as any);

    const suspect = await service.findSuspectCommit();
    expect(suspect).toBeNull();
  });

  it('should create an issue when configured', async () => {
    const mockCreatedIssue = {
      number: 42,
      url: 'https://api.github.com/repos/Aryan-Kumar-7/TracePulse/issues/42',
      html_url: 'https://github.com/Aryan-Kumar-7/TracePulse/issues/42',
      title: '[TracePulse Incident] order-service: Error Spike',
      state: 'open',
      created_at: '2026-11-28T19:35:00Z',
    };

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 201,
      json: vi.fn().mockResolvedValue(mockCreatedIssue),
    } as any);

    const result = await service.createIssue({
      title: '[TracePulse Incident] order-service: Error Spike',
      body: 'Detailed incident report',
      labels: ['incident', 'critical'],
    });

    expect(result.number).toBe(42);
    expect(result.htmlUrl).toBe('https://github.com/Aryan-Kumar-7/TracePulse/issues/42');
    expect(result.title).toBe('[TracePulse Incident] order-service: Error Spike');
  });

  it('should throw an error when attempting to create issue without token', async () => {
    const unconfiguredConfig = {
      get: vi.fn(() => undefined),
    } as unknown as ConfigService;
    const unconfiguredService = new GithubService(unconfiguredConfig);

    await expect(
      unconfiguredService.createIssue({
        title: 'Title',
        body: 'Body',
      }),
    ).rejects.toThrow('GitHub integration is not configured');
  });

  it('should use targetContext.branch when finding suspect commits', async () => {
    const incidentTime = new Date('2026-11-28T19:30:00Z');
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: vi.fn().mockResolvedValue([
        {
          sha: 'devsha9999999',
          commit: {
            message: 'chore: bump timeout',
            author: { name: 'Dev', date: '2026-11-28T19:20:00Z' },
          },
          html_url: 'https://github.com/Org/App/commit/devsha9999999',
        },
      ]),
    } as any);

    const suspect = await service.findSuspectCommit(incidentTime, 60, {
      owner: 'Org',
      repo: 'App',
      token: 'ghs_inst_token',
      branch: 'release/v2',
    });

    expect(suspect?.sha).toBe('devsha9999999');
    const [calledUrl, calledInit] = (global.fetch as any).mock.calls[0];
    expect(calledUrl).toContain('/repos/Org/App/commits?');
    expect(calledUrl).toContain('sha=release%2Fv2');
    expect(calledInit.headers.Authorization).toBe('Bearer ghs_inst_token');
  });

  it('should fetch commit details including changed files summary', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: vi.fn().mockResolvedValue({
        sha: 'abc123456',
        commit: {
          message: 'fix: retry logic\n\nMore details',
          author: { name: 'Alice', email: 'alice@example.com', date: '2026-11-28T19:00:00Z' },
        },
        author: { login: 'alice' },
        html_url: 'https://github.com/Org/App/commit/abc123456',
        stats: { total: 10, additions: 7, deletions: 3 },
        files: [
          {
            filename: 'src/retry.ts',
            status: 'modified',
            additions: 7,
            deletions: 3,
            changes: 10,
          },
        ],
      }),
    } as any);

    const detail = await service.getCommitDetails('abc123456', {
      owner: 'Org',
      repo: 'App',
      token: 'ghs_inst_token',
    });

    expect(detail).not.toBeNull();
    expect(detail?.shortSha).toBe('abc1234');
    expect(detail?.stats?.additions).toBe(7);
    expect(detail?.files).toHaveLength(1);
    expect(detail?.files[0].filename).toBe('src/retry.ts');
  });
});
