export interface GithubCommitSummary {
  sha: string;
  shortSha: string;
  message: string;
  authorName: string;
  authorEmail?: string;
  authorLogin?: string;
  pushedAt: string;
  url: string;
}

export interface GithubIssueResult {
  number: number;
  url: string;
  htmlUrl: string;
  title: string;
  state: string;
  createdAt: string;
}

export interface CreateIssueInput {
  title: string;
  body: string;
  labels?: string[];
  assignees?: string[];
}

export interface GithubRepositorySummary {
  id: number;
  name: string;
  fullName: string;
  owner: string;
  private: boolean;
  htmlUrl: string;
  defaultBranch: string;
  description?: string;
}

export interface GithubInstallationSummary {
  id: number;
  accountLogin: string;
  accountType: string;
  accountAvatar?: string;
  htmlUrl?: string;
}

export interface GithubTargetContext {
  token?: string;
  owner?: string;
  repo?: string;
  branch?: string;
}

export interface GithubCommitFileChange {
  filename: string;
  status: string;
  additions: number;
  deletions: number;
  changes: number;
}

export interface GithubCommitDetail extends GithubCommitSummary {
  stats?: {
    total: number;
    additions: number;
    deletions: number;
  };
  files: GithubCommitFileChange[];
}

