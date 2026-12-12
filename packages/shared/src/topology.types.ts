export type TopologyWindowMinutes = 5 | 15 | 60 | 1440;

export type ServiceNodeType =
  | 'SERVICE'
  | 'DATABASE'
  | 'CACHE'
  | 'QUEUE'
  | 'EXTERNAL';

export type ServiceHealthStatus = 'HEALTHY' | 'DEGRADED' | 'BREACH';

export interface ServiceMapNode {
  id: string;
  label: string;
  type: ServiceNodeType;
  totalSpans: number;
  errorSpans: number;
  rpm: number;
  errorRate: number;
  p50LatencyMs: number;
  p95LatencyMs: number;
  p99LatencyMs: number;
  healthStatus: ServiceHealthStatus;
  breachReasons: string[];
  activeIncidentCount: number;
  sampleTraceId?: string;
  isVirtual?: boolean;
  dbSystem?: string;
}

export interface ServiceMapEdge {
  id: string;
  source: string;
  target: string;
  callCount: number;
  errorCount: number;
  rpm: number;
  errorRate: number;
  avgDurationMs: number;
  p95DurationMs: number;
  status: ServiceHealthStatus;
  isVirtual?: boolean;
}

export interface ServiceMapSummary {
  totalNodes: number;
  totalEdges: number;
  healthyCount: number;
  degradedCount: number;
  breachCount: number;
  totalRpm: number;
  globalErrorRate: number;
}

export interface ServiceMapResponse {
  windowMinutes: number;
  generatedAt: string;
  projectId: string | null;
  includeExternal: boolean;
  nodes: ServiceMapNode[];
  edges: ServiceMapEdge[];
  summary: ServiceMapSummary;
}
