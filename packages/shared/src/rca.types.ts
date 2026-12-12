export interface SpanTreeNode {
  spanId: string;
  parentSpanId: string;
  traceId: string;
  serviceName: string;
  name: string;
  kind: string;
  startTime: string;
  endTime: string;
  durationMs: number;
  statusCode: string;
  statusMessage?: string;
  attributes: Record<string, string>;
  events?: Array<{
    time: string;
    name: string;
    attributes: Record<string, string>;
  }>;
  depth: number;
  isRoot: boolean;
  isFailing: boolean;
  children: SpanTreeNode[];
}

export interface SpanTree {
  traceId: string;
  rootNodes: SpanTreeNode[];
  totalSpans: number;
  services: string[];
  durationMs: number;
  hasErrors: boolean;
}

export type FailureClassification =
  | 'EXCEPTION'
  | 'HTTP_5XX'
  | 'DB_TIMEOUT'
  | 'LATENCY_BOTTLENECK'
  | 'UNKNOWN'
  | 'NONE';

export interface CriticalFailurePath {
  hasFailure: boolean;
  rootFailingSpan: SpanTreeNode | null;
  path: SpanTreeNode[];
  failureType: FailureClassification;
  errorMessage?: string;
  exceptionType?: string;
  httpStatusCode?: number;
  dbSystem?: string;
  dbStatement?: string;
  durationMs: number;
  impactedServices: string[];
}

export interface DiagnosisResult {
  summary: string;
  markdown: string;
  severity: 'P1' | 'P2' | 'P3' | 'P4';
  failingService?: string;
  rootCause?: string;
  provider: 'gemini' | 'heuristic_fallback';
  generatedAt: string;
}

export interface SuspectCommitInfo {
  sha: string;
  shortSha: string;
  message: string;
  authorName: string;
  pushedAt: string;
  url: string;
}

export interface GithubIssueInfo {
  number: number;
  url: string;
  htmlUrl: string;
  title: string;
  state: string;
  createdAt: string;
}

export type IncidentChatRole = 'USER' | 'ASSISTANT';

export type IncidentChatProvider = 'gemini' | 'heuristic_fallback';

export interface IncidentChatMessageItem {
  id: string;
  incidentId: string;
  userId: string;
  role: IncidentChatRole;
  content: string;
  provider: IncidentChatProvider | string | null;
  createdAt: string;
}

export interface IncidentChatHistoryResponse {
  incidentId: string;
  messages: IncidentChatMessageItem[];
}

export interface SendIncidentChatMessageResponse {
  incidentId: string;
  userMessage: IncidentChatMessageItem;
  assistantMessage: IncidentChatMessageItem;
}

export interface ClearIncidentChatResponse {
  incidentId: string;
  cleared: boolean;
  deletedCount: number;
}

export type TraceTimeRange = '5m' | '15m' | '1h' | '24h' | '7d';

export interface TraceSearchItem {
  traceId: string;
  rootService: string;
  rootSpanName: string;
  services: string[];
  statusCode: string;
  durationMs: number;
  spanCount: number;
  errorCount: number;
  startTime: string;
}

export interface TraceSearchResponse {
  traces: TraceSearchItem[];
  availableServices: string[];
  limit: number;
  offset: number;
  hasMore: boolean;
  nextOffset: number | null;
}


