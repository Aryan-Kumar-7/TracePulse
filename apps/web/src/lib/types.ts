import type {
  SpanTreeNode,
  CriticalFailurePath,
  FailureClassification,
  DiagnosisResult,
  SuspectCommitInfo,
  GithubIssueInfo,
} from '@tracepulse/shared';

export type {
  SpanTreeNode,
  CriticalFailurePath,
  FailureClassification,
  DiagnosisResult,
  SuspectCommitInfo,
  GithubIssueInfo,
};

export interface TraceTreeResponse {
  traceId: string;
  totalSpans: number;
  durationMs: number;
  services: string[];
  hasErrors: boolean;
  criticalPath: CriticalFailurePath;
  asciiTree: string;
  rootNodes: SpanTreeNode[];
}

export type IncidentStatus = 'OPEN' | 'INVESTIGATING' | 'RESOLVED' | 'MUTED';

export interface Incident {
  id: string;
  projectId: string;
  serviceName: string;
  traceId: string | null;
  errorRate: number;
  p99LatencyMs: number;
  summary: string;
  rootCauseMarkdown: string | null;
  status: IncidentStatus;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
  suspectCommitSha?: string | null;
  suspectCommitMessage?: string | null;
  suspectCommitAuthor?: string | null;
  suspectCommitUrl?: string | null;
  githubIssueNumber?: number | null;
  githubIssueUrl?: string | null;
  project?: {
    id: string;
    name: string;
    slug: string;
  };
}

export interface HealthResponse {
  status: 'healthy' | 'degraded';
  timestamp: string;
  uptime: number;
  services: {
    redis: 'up' | 'down';
    clickhouse: 'up' | 'down';
    postgres: 'up' | 'down';
  };
}

export interface ServiceMetrics {
  serviceName: string;
  service_name?: string;
  totalSpans: number;
  total_spans?: number;
  errorSpans: number;
  error_spans?: number;
  errorRate: number;
  error_rate?: number;
  p50LatencyMs: number;
  p50_latency_ms?: number;
  p95LatencyMs: number;
  p95_latency_ms?: number;
  p99LatencyMs: number;
  p99_latency_ms?: number;
  throughput?: number;
  throughputRpm?: number;
  sampleTraceId?: string;
  sample_trace_id?: string;
}

export interface RecentTraceItem {
  traceId: string;
  rootService: string;
  rootSpanName: string;
  statusCode: string;
  durationMs: number;
  startTime: string;
  spanCount: number;
}

export interface GithubIntegrationStatus {
  isAppConfigured: boolean;
  isPatConfigured: boolean;
  appSlug: string | null;
  installUrl: string | null;
  project: {
    id: string;
    name: string;
    slug: string;
    githubRepoOwner?: string | null;
    githubRepoName?: string | null;
    githubDefaultBranch?: string | null;
    githubInstallation?: {
      installationId: number;
      accountLogin: string;
      accountType: string;
      accountAvatar?: string | null;
    } | null;
  } | null;
}

export interface GithubCommitItem {
  sha: string;
  shortSha: string;
  message: string;
  authorName: string;
  authorEmail?: string;
  authorLogin?: string;
  pushedAt: string;
  url: string;
}

export interface GithubCommitsResponse {
  projectId: string;
  repository: string | null;
  branch: string;
  commits: GithubCommitItem[];
  message?: string;
}

export interface GithubRepository {
  id: number;
  name: string;
  fullName: string;
  owner: string;
  private: boolean;
  htmlUrl: string;
  defaultBranch: string;
  description?: string;
}

export interface User {
  id: string;
  email: string;
  name: string | null;
  role: 'ADMIN' | 'MEMBER' | 'VIEWER' | string;
  avatarUrl: string | null;
  githubId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ApiKeyItem {
  id: string;
  name: string;
  prefix: string;
  rateLimit: number;
  lastUsedAt: string | null;
  createdAt: string;
  key?: string; // only present on creation
  projectId?: string;
}

export interface ProjectItem {
  id: string;
  name: string;
  slug: string;
  ownerId?: string;
  apiKeys?: ApiKeyItem[];
  githubRepoOwner?: string | null;
  githubRepoName?: string | null;
  githubDefaultBranch?: string | null;
  githubInstallation?: {
    installationId: number;
    accountLogin: string;
    accountAvatar?: string | null;
  } | null;
  _count?: {
    incidents?: number;
    apiKeys?: number;
    alertRules?: number;
  };
  createdAt?: string;
  updatedAt?: string;
}

