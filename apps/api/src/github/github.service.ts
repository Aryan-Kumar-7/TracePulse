import { BadGatewayException, BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  GithubCommitSummary,
  GithubCommitDetail,
  GithubIssueResult,
  CreateIssueInput,
  GithubTargetContext,
} from './github.types';

@Injectable()
export class GithubService {
  private readonly logger = new Logger(GithubService.name);
  private readonly apiBaseUrl: string;
  private readonly token: string | undefined;
  private readonly owner: string;
  private readonly repo: string;

  constructor(private readonly configService: ConfigService) {
    this.apiBaseUrl =
      this.configService.get<string>('GITHUB_API_BASE_URL') ||
      process.env.GITHUB_API_BASE_URL ||
      'https://api.github.com';
    this.token =
      this.configService.get<string>('GITHUB_TOKEN') ||
      process.env.GITHUB_TOKEN ||
      undefined;
    this.owner =
      this.configService.get<string>('GITHUB_REPO_OWNER') ||
      process.env.GITHUB_REPO_OWNER ||
      '';
    this.repo =
      this.configService.get<string>('GITHUB_REPO_NAME') ||
      process.env.GITHUB_REPO_NAME ||
      '';
  }

  /**
   * Returns true if a GitHub token is configured globally or passed in context.
   */
  isConfigured(context?: GithubTargetContext): boolean {
    const activeToken = context?.token || this.token;
    return Boolean(activeToken && activeToken.trim().length > 0);
  }

  /**
   * Helper to build standard GitHub REST headers.
   */
  private getHeaders(targetToken?: string): Record<string, string> {
    const activeToken = targetToken || this.token;
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'TracePulse-APM-v2',
    };

    if (activeToken && activeToken.trim().length > 0) {
      headers['Authorization'] = `Bearer ${activeToken.trim()}`;
    }

    return headers;
  }

  /**
   * Queries commits from the target repository on a given branch within a time window.
   */
  async getRecentCommits(
    params?: {
      since?: Date;
      until?: Date;
      branch?: string;
      limit?: number;
    },
    targetContext?: GithubTargetContext,
  ): Promise<GithubCommitSummary[]> {
    const branch = params?.branch || 'main';
    const limit = params?.limit || 20;
    const owner = (targetContext?.owner || this.owner || '').trim();
    const repo = (targetContext?.repo || this.repo || '').trim();

    if (!owner || !repo) {
      return [];
    }

    const queryParams = new URLSearchParams({
      sha: branch,
      per_page: String(limit),
    });

    if (params?.since) {
      queryParams.set('since', params.since.toISOString());
    }
    if (params?.until) {
      queryParams.set('until', params.until.toISOString());
    }

    const url = `${this.apiBaseUrl}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commits?${queryParams.toString()}`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10_000);

    try {
      const res = await fetch(url, {
        method: 'GET',
        headers: this.getHeaders(targetContext?.token),
        signal: controller.signal,
      });

      if (!res.ok) {
        const errorBody = await res.text().catch(() => '');
        this.logger.warn(
          `GitHub Commits API (${owner}/${repo}) returned HTTP ${res.status}: ${errorBody.slice(0, 300)}`,
        );
        return [];
      }

      const rawCommits = (await res.json()) as any[];
      if (!Array.isArray(rawCommits)) {
        return [];
      }

      return rawCommits.map((c) => ({
        sha: c.sha,
        shortSha: c.sha.slice(0, 7),
        message: c.commit?.message?.split('\n')[0] || 'No commit message',
        authorName: c.commit?.author?.name || c.author?.login || 'Unknown Author',
        authorEmail: c.commit?.author?.email,
        authorLogin: c.author?.login,
        pushedAt: c.commit?.author?.date || c.commit?.committer?.date || new Date().toISOString(),
        url: c.html_url || `https://github.com/${owner}/${repo}/commit/${c.sha}`,
      }));
    } catch (err: any) {
      this.logger.warn(`Failed to fetch commits from GitHub (${err?.message || err})`);
      return [];
    } finally {
      clearTimeout(timeout);
    }
  }

  /**
   * Finds the most recent suspect commit pushed to the target branch in the lookback window
   * preceding the incident's creation time (default: 60 minutes).
   */
  async findSuspectCommit(
    incidentCreatedAt: Date = new Date(),
    lookbackMinutes = 60,
    targetContext?: GithubTargetContext,
  ): Promise<GithubCommitSummary | null> {
    const since = new Date(incidentCreatedAt.getTime() - lookbackMinutes * 60 * 1000);
    const until = incidentCreatedAt;
    const owner = targetContext?.owner || this.owner;
    const repo = targetContext?.repo || this.repo;
    const branch = targetContext?.branch || 'main';

    this.logger.debug(
      `Scanning for suspect commits on ${owner}/${repo}@${branch} between ${since.toISOString()} and ${until.toISOString()}...`,
    );

    const commits = await this.getRecentCommits(
      {
        since,
        until,
        branch,
        limit: 10,
      },
      targetContext,
    );

    if (commits.length === 0) {
      return null;
    }

    // Commits are sorted newest first by GitHub
    return commits[0];
  }

  /**
   * Retrieves detailed commit metadata and changed-files summary for a specific commit SHA.
   */
  async getCommitDetails(
    sha: string,
    targetContext?: GithubTargetContext,
  ): Promise<GithubCommitDetail | null> {
    const owner = targetContext?.owner || this.owner;
    const repo = targetContext?.repo || this.repo;
    if (!sha || !owner || !repo) {
      return null;
    }

    const url = `${this.apiBaseUrl}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commits/${encodeURIComponent(sha)}`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10_000);

    try {
      const res = await fetch(url, {
        method: 'GET',
        headers: this.getHeaders(targetContext?.token),
        signal: controller.signal,
      });

      if (!res.ok) {
        const errorBody = await res.text().catch(() => '');
        this.logger.warn(
          `GitHub Commit Detail API (${owner}/${repo}@${sha}) returned HTTP ${res.status}: ${errorBody.slice(0, 300)}`,
        );
        return null;
      }

      const c = (await res.json()) as any;
      const files = Array.isArray(c.files)
        ? c.files.map((f: any) => ({
            filename: f.filename,
            status: f.status,
            additions: Number(f.additions || 0),
            deletions: Number(f.deletions || 0),
            changes: Number(f.changes || 0),
          }))
        : [];

      return {
        sha: c.sha,
        shortSha: (c.sha || sha).slice(0, 7),
        message: c.commit?.message?.split('\n')[0] || 'No commit message',
        authorName: c.commit?.author?.name || c.author?.login || 'Unknown Author',
        authorEmail: c.commit?.author?.email,
        authorLogin: c.author?.login,
        pushedAt:
          c.commit?.author?.date ||
          c.commit?.committer?.date ||
          new Date().toISOString(),
        url: c.html_url || `https://github.com/${owner}/${repo}/commit/${c.sha || sha}`,
        stats: c.stats
          ? {
              total: Number(c.stats.total || 0),
              additions: Number(c.stats.additions || 0),
              deletions: Number(c.stats.deletions || 0),
            }
          : undefined,
        files,
      };
    } catch (err: any) {
      this.logger.warn(
        `Failed to fetch commit details from GitHub (${err?.message || err})`,
      );
      return null;
    } finally {
      clearTimeout(timeout);
    }
  }

  /**
   * Creates a new GitHub Issue in the target repository.
   */
  async createIssue(
    input: CreateIssueInput,
    targetContext?: GithubTargetContext,
  ): Promise<GithubIssueResult> {
    if (!this.isConfigured(targetContext)) {
      throw new BadRequestException(
        'GitHub integration is not configured. Please connect a GitHub App or set GITHUB_TOKEN.',
      );
    }

    const owner = targetContext?.owner || this.owner;
    const repo = targetContext?.repo || this.repo;
    if (!owner || !repo) {
      throw new BadRequestException(
        'GitHub repository owner and name are required to create an issue.',
      );
    }
    const url = `${this.apiBaseUrl}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12_000);

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          ...this.getHeaders(targetContext?.token),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          title: input.title,
          body: input.body,
          labels: input.labels || ['incident', 'automated-postmortem'],
          assignees: input.assignees,
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        const errorText = await res.text().catch(() => '');
        throw new BadGatewayException(
          `GitHub Issue creation failed on ${owner}/${repo} (HTTP ${res.status}): ${errorText.slice(0, 200)}`,
        );
      }

      const data = (await res.json()) as any;

      return {
        number: data.number,
        url: data.url,
        htmlUrl: data.html_url,
        title: data.title,
        state: data.state,
        createdAt: data.created_at,
      };
    } finally {
      clearTimeout(timeout);
    }
  }

  /**
   * Retrieves an existing GitHub Issue to verify state.
   */
  async getIssue(
    issueNumber: number,
    targetContext?: GithubTargetContext,
  ): Promise<GithubIssueResult | null> {
    const owner = targetContext?.owner || this.owner;
    const repo = targetContext?.repo || this.repo;
    const url = `${this.apiBaseUrl}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues/${issueNumber}`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8_000);

    try {
      const res = await fetch(url, {
        method: 'GET',
        headers: this.getHeaders(targetContext?.token),
        signal: controller.signal,
      });

      if (res.status === 404) {
        return null;
      }

      if (!res.ok) {
        throw new Error(`Failed to retrieve issue #${issueNumber} from ${owner}/${repo} (HTTP ${res.status})`);
      }

      const data = (await res.json()) as any;
      return {
        number: data.number,
        url: data.url,
        htmlUrl: data.html_url,
        title: data.title,
        state: data.state,
        createdAt: data.created_at,
      };
    } finally {
      clearTimeout(timeout);
    }
  }
}
