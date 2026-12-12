import {
  ServiceHealthStatus,
  ServiceMapEdge,
  ServiceMapNode,
  ServiceMapResponse,
  ServiceMapSummary,
  ServiceNodeType,
} from '@tracepulse/shared';
import {
  AnomalyThresholds,
  DEFAULT_ANOMALY_THRESHOLDS,
} from '../anomaly/anomaly.types';
import { evaluateServiceAnomaly } from '../anomaly/anomaly-evaluator';

export interface ClickHouseTopologyServiceRow {
  service_name: string;
  total_spans: string | number;
  error_spans: string | number;
  error_rate: string | number;
  p50_latency_ms: string | number;
  p95_latency_ms: string | number;
  p99_latency_ms: string | number;
  sample_error_trace_id?: string;
  sample_trace_id?: string;
}

export interface ClickHouseTopologyEdgeRow {
  source: string;
  target: string;
  call_count: string | number;
  error_count: string | number;
  avg_duration_ms: string | number;
  p95_duration_ms: string | number;
}

export interface ClickHouseVirtualDependencyRow {
  source: string;
  db_system?: string;
  db_name?: string;
  messaging_system?: string;
  peer_service?: string;
  peer_host?: string;
  call_count: string | number;
  error_count: string | number;
  avg_duration_ms: string | number;
  p50_duration_ms?: string | number;
  p95_duration_ms: string | number;
  p99_duration_ms?: string | number;
  sample_error_trace_id?: string;
  sample_trace_id?: string;
}

export interface TopologyAlertRule {
  serviceName: string;
  metric: string;
  threshold: number;
}

export interface BuildTopologyGraphInput {
  windowMinutes: number;
  projectId: string | null;
  includeExternal: boolean;
  serviceRows: ClickHouseTopologyServiceRow[];
  edgeRows: ClickHouseTopologyEdgeRow[];
  virtualRows: ClickHouseVirtualDependencyRow[];
  alertRules: TopologyAlertRule[];
  openIncidentCounts: Record<string, number>;
}

const ZERO_UUID = '00000000-0000-0000-0000-000000000000';

const CACHE_SYSTEMS = new Set(['redis', 'memcached', 'valkey', 'elasticache']);
const QUEUE_SYSTEMS = new Set([
  'kafka',
  'rabbitmq',
  'sqs',
  'nats',
  'pulsar',
  'activemq',
  'sns',
]);
const DB_SYSTEMS = new Set([
  'postgres',
  'postgresql',
  'mysql',
  'mariadb',
  'mongodb',
  'sqlite',
  'clickhouse',
  'dynamodb',
  'cassandra',
  'mssql',
  'oracle',
  'cockroachdb',
  'spanner',
]);

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function pickSampleTraceId(
  errorTraceId?: string,
  traceId?: string,
): string | undefined {
  if (errorTraceId && errorTraceId !== ZERO_UUID) return errorTraceId;
  if (traceId && traceId !== ZERO_UUID) return traceId;
  return undefined;
}

/**
 * Classifies a service or virtual node into SERVICE, DATABASE, CACHE, QUEUE, or EXTERNAL.
 */
export function classifyNodeType(
  name: string,
  hint?: { dbSystem?: string; messagingSystem?: string; isExternalHost?: boolean },
): ServiceNodeType {
  const dbSys = (hint?.dbSystem || '').trim().toLowerCase();
  const msgSys = (hint?.messagingSystem || '').trim().toLowerCase();
  const normalized = name.trim().toLowerCase();

  if (CACHE_SYSTEMS.has(dbSys) || CACHE_SYSTEMS.has(normalized)) {
    return 'CACHE';
  }
  if (msgSys || QUEUE_SYSTEMS.has(normalized)) {
    return 'QUEUE';
  }
  if (dbSys || DB_SYSTEMS.has(normalized)) {
    return 'DATABASE';
  }
  if (hint?.isExternalHost) {
    return 'EXTERNAL';
  }
  if (
    normalized.includes('postgres') ||
    normalized.includes('mysql') ||
    normalized.includes('mongo') ||
    normalized.includes('clickhouse') ||
    normalized.endsWith('-db')
  ) {
    return 'DATABASE';
  }
  if (normalized.includes('redis') || normalized.includes('cache')) {
    return 'CACHE';
  }
  if (normalized.includes('kafka') || normalized.includes('queue')) {
    return 'QUEUE';
  }
  return 'SERVICE';
}

/**
 * Derives edge health from edge error rate and tail latency.
 */
export function deriveEdgeStatus(
  errorRate: number,
  p95DurationMs: number,
): ServiceHealthStatus {
  if (errorRate >= 5 || p95DurationMs >= 2000) {
    return 'BREACH';
  }
  if (errorRate >= 1 || p95DurationMs >= 800) {
    return 'DEGRADED';
  }
  return 'HEALTHY';
}

/**
 * Resolves the canonical virtual dependency node ID, display label, and type
 * from OpenTelemetry span attributes.
 */
export function resolveVirtualDependencyTarget(
  row: ClickHouseVirtualDependencyRow,
): { id: string; label: string; type: ServiceNodeType; dbSystem?: string } | null {
  const dbSys = (row.db_system || '').trim().toLowerCase();
  const dbName = (row.db_name || '').trim();
  const msgSys = (row.messaging_system || '').trim().toLowerCase();
  const peerService = (row.peer_service || '').trim();
  const peerHost = (row.peer_host || '').trim();

  if (dbSys) {
    const type = classifyNodeType(dbSys, { dbSystem: dbSys });
    const prefix = type === 'CACHE' ? 'cache' : 'db';
    const label = dbName ? `${dbSys} (${dbName})` : dbSys;
    const id = dbName ? `${prefix}:${dbSys}:${dbName}` : `${prefix}:${dbSys}`;
    return { id, label, type, dbSystem: dbSys };
  }

  if (msgSys) {
    return {
      id: `queue:${msgSys}`,
      label: msgSys,
      type: 'QUEUE',
      dbSystem: msgSys,
    };
  }

  if (peerService) {
    return {
      id: peerService,
      label: peerService,
      type: classifyNodeType(peerService),
    };
  }

  if (peerHost) {
    return {
      id: `external:${peerHost}`,
      label: peerHost,
      type: 'EXTERNAL',
    };
  }

  return null;
}

/**
 * Pure graph builder transforming ClickHouse aggregation rows + PostgreSQL alert/incident metadata
 * into a complete ServiceMapResponse with blast-radius health propagation.
 */
export function buildServiceTopologyGraph(
  input: BuildTopologyGraphInput,
): ServiceMapResponse {
  const windowMinutes = Math.max(input.windowMinutes, 1);
  const nodeMap = new Map<string, ServiceMapNode>();
  const edgeMap = new Map<string, ServiceMapEdge>();
  const realServiceNames = new Set<string>();

  // 1. Build real service nodes from per-service telemetry
  for (const row of input.serviceRows) {
    const serviceName = (row.service_name || '').trim();
    if (!serviceName) continue;
    realServiceNames.add(serviceName);

    const totalSpans = Number(row.total_spans) || 0;
    const errorSpans = Number(row.error_spans) || 0;
    const errorRate =
      totalSpans > 0
        ? round2(Number(row.error_rate) || (errorSpans / totalSpans) * 100)
        : 0;
    const p50LatencyMs = round2(Number(row.p50_latency_ms) || 0);
    const p95LatencyMs = round2(Number(row.p95_latency_ms) || 0);
    const p99LatencyMs = round2(Number(row.p99_latency_ms) || 0);
    const rpm = round1(totalSpans / windowMinutes);

    const customThresholds: Partial<AnomalyThresholds> = {};
    for (const rule of input.alertRules) {
      if (rule.serviceName === serviceName) {
        if (rule.metric === 'ERROR_RATE') {
          customThresholds.errorRateThresholdPercent = rule.threshold;
        } else if (rule.metric === 'P99_LATENCY') {
          customThresholds.p99LatencyThresholdMs = rule.threshold;
        } else if (rule.metric === 'P95_LATENCY') {
          customThresholds.p95LatencyThresholdMs = rule.threshold;
        }
      }
    }

    const evaluation = evaluateServiceAnomaly(
      {
        serviceName,
        totalSpans,
        errorSpans,
        errorRate,
        p50LatencyMs,
        p95LatencyMs,
        p99LatencyMs,
        throughput: rpm,
        throughputRpm: rpm,
      },
      customThresholds,
    );

    const activeIncidentCount = input.openIncidentCounts[serviceName] || 0;
    const breachReasons = [...evaluation.reasons];
    const effectiveP99Threshold =
      customThresholds.p99LatencyThresholdMs ??
      DEFAULT_ANOMALY_THRESHOLDS.p99LatencyThresholdMs;
    const effectiveErrorThreshold =
      customThresholds.errorRateThresholdPercent ??
      DEFAULT_ANOMALY_THRESHOLDS.errorRateThresholdPercent;

    let healthStatus: ServiceHealthStatus = 'HEALTHY';
    if (evaluation.isBreached || activeIncidentCount > 0) {
      healthStatus = 'BREACH';
      if (activeIncidentCount > 0 && breachReasons.length === 0) {
        breachReasons.push(
          `${activeIncidentCount} active incident${activeIncidentCount > 1 ? 's' : ''} open`,
        );
      }
    } else if (
      errorRate >= Math.min(1, effectiveErrorThreshold * 0.5) ||
      p99LatencyMs >= effectiveP99Threshold * 0.7
    ) {
      healthStatus = 'DEGRADED';
      if (errorRate >= Math.min(1, effectiveErrorThreshold * 0.5)) {
        breachReasons.push(`Elevated error rate (${errorRate.toFixed(1)}%)`);
      }
      if (p99LatencyMs >= effectiveP99Threshold * 0.7) {
        breachReasons.push(
          `Elevated P99 latency (${p99LatencyMs.toFixed(0)}ms)`,
        );
      }
    }

    nodeMap.set(serviceName, {
      id: serviceName,
      label: serviceName,
      type: classifyNodeType(serviceName),
      totalSpans,
      errorSpans,
      rpm,
      errorRate,
      p50LatencyMs,
      p95LatencyMs,
      p99LatencyMs,
      healthStatus,
      breachReasons,
      activeIncidentCount,
      sampleTraceId: pickSampleTraceId(
        row.sample_error_trace_id,
        row.sample_trace_id,
      ),
      isVirtual: false,
    });
  }

  // 2. Build real parent->child service edges
  const realEdgePairs = new Set<string>();
  for (const row of input.edgeRows) {
    const source = (row.source || '').trim();
    const target = (row.target || '').trim();
    if (!source || !target || source === target) continue;

    // Ensure endpoints exist as nodes even if one side straddled the window edge
    for (const endpoint of [source, target]) {
      if (!nodeMap.has(endpoint)) {
        nodeMap.set(endpoint, {
          id: endpoint,
          label: endpoint,
          type: classifyNodeType(endpoint),
          totalSpans: 0,
          errorSpans: 0,
          rpm: 0,
          errorRate: 0,
          p50LatencyMs: 0,
          p95LatencyMs: 0,
          p99LatencyMs: 0,
          healthStatus: 'HEALTHY',
          breachReasons: [],
          activeIncidentCount: input.openIncidentCounts[endpoint] || 0,
          isVirtual: false,
        });
      }
    }

    const callCount = Number(row.call_count) || 0;
    const errorCount = Number(row.error_count) || 0;
    const errorRate = callCount > 0 ? round2((errorCount / callCount) * 100) : 0;
    const avgDurationMs = round2(Number(row.avg_duration_ms) || 0);
    const p95DurationMs = round2(Number(row.p95_duration_ms) || 0);
    const rpm = round1(callCount / windowMinutes);

    const edgeId = `${source}->${target}`;
    realEdgePairs.add(edgeId);
    edgeMap.set(edgeId, {
      id: edgeId,
      source,
      target,
      callCount,
      errorCount,
      rpm,
      errorRate,
      avgDurationMs,
      p95DurationMs,
      status: deriveEdgeStatus(errorRate, p95DurationMs),
      isVirtual: false,
    });
  }

  // 3. Optionally extract virtual DB / Cache / Queue / External dependency nodes
  if (input.includeExternal) {
    interface VirtualAccumulator {
      id: string;
      label: string;
      type: ServiceNodeType;
      dbSystem?: string;
      totalSpans: number;
      errorSpans: number;
      weightedP50Sum: number;
      weightedP95Sum: number;
      weightedP99Sum: number;
      sampleTraceId?: string;
    }
    const virtualAcc = new Map<string, VirtualAccumulator>();

    for (const row of input.virtualRows) {
      const source = (row.source || '').trim();
      if (!source || !nodeMap.has(source)) continue;

      const resolved = resolveVirtualDependencyTarget(row);
      if (!resolved) continue;

      // Skip self-loops or duplicates already covered by a real service edge
      if (resolved.id === source) continue;
      if (realServiceNames.has(resolved.id) && realEdgePairs.has(`${source}->${resolved.id}`)) {
        continue;
      }
      // If source itself is already a DB service matching dbSystem, skip redundant virtual self-edge
      if (
        resolved.dbSystem &&
        (source.toLowerCase() === resolved.dbSystem ||
          source.toLowerCase().includes(resolved.dbSystem))
      ) {
        continue;
      }

      const callCount = Number(row.call_count) || 0;
      if (callCount <= 0) continue;
      const errorCount = Number(row.error_count) || 0;
      const avgDurationMs = round2(Number(row.avg_duration_ms) || 0);
      const p50 = round2(Number(row.p50_duration_ms ?? row.avg_duration_ms) || 0);
      const p95 = round2(Number(row.p95_duration_ms) || 0);
      const p99 = round2(Number(row.p99_duration_ms ?? row.p95_duration_ms) || 0);
      const errorRate = round2((errorCount / callCount) * 100);
      const rpm = round1(callCount / windowMinutes);
      const sampleTraceId = pickSampleTraceId(
        row.sample_error_trace_id,
        row.sample_trace_id,
      );

      const edgeId = `${source}->${resolved.id}`;
      const existingEdge = edgeMap.get(edgeId);
      if (existingEdge) {
        const combinedCalls = existingEdge.callCount + callCount;
        const combinedErrors = existingEdge.errorCount + errorCount;
        const combinedErrRate =
          combinedCalls > 0 ? round2((combinedErrors / combinedCalls) * 100) : 0;
        const combinedAvg =
          combinedCalls > 0
            ? round2(
                (existingEdge.avgDurationMs * existingEdge.callCount +
                  avgDurationMs * callCount) /
                  combinedCalls,
              )
            : 0;
        const combinedP95 = Math.max(existingEdge.p95DurationMs, p95);
        existingEdge.callCount = combinedCalls;
        existingEdge.errorCount = combinedErrors;
        existingEdge.rpm = round1(combinedCalls / windowMinutes);
        existingEdge.errorRate = combinedErrRate;
        existingEdge.avgDurationMs = combinedAvg;
        existingEdge.p95DurationMs = combinedP95;
        existingEdge.status = deriveEdgeStatus(combinedErrRate, combinedP95);
      } else {
        edgeMap.set(edgeId, {
          id: edgeId,
          source,
          target: resolved.id,
          callCount,
          errorCount,
          rpm,
          errorRate,
          avgDurationMs,
          p95DurationMs: p95,
          status: deriveEdgeStatus(errorRate, p95),
          isVirtual: !realServiceNames.has(resolved.id),
        });
      }

      if (!realServiceNames.has(resolved.id)) {
        const acc = virtualAcc.get(resolved.id) || {
          id: resolved.id,
          label: resolved.label,
          type: resolved.type,
          dbSystem: resolved.dbSystem,
          totalSpans: 0,
          errorSpans: 0,
          weightedP50Sum: 0,
          weightedP95Sum: 0,
          weightedP99Sum: 0,
          sampleTraceId,
        };
        acc.totalSpans += callCount;
        acc.errorSpans += errorCount;
        acc.weightedP50Sum += p50 * callCount;
        acc.weightedP95Sum += p95 * callCount;
        acc.weightedP99Sum += p99 * callCount;
        if (!acc.sampleTraceId && sampleTraceId) {
          acc.sampleTraceId = sampleTraceId;
        }
        virtualAcc.set(resolved.id, acc);
      }
    }

    for (const acc of virtualAcc.values()) {
      const errorRate =
        acc.totalSpans > 0 ? round2((acc.errorSpans / acc.totalSpans) * 100) : 0;
      const p50LatencyMs =
        acc.totalSpans > 0 ? round2(acc.weightedP50Sum / acc.totalSpans) : 0;
      const p95LatencyMs =
        acc.totalSpans > 0 ? round2(acc.weightedP95Sum / acc.totalSpans) : 0;
      const p99LatencyMs =
        acc.totalSpans > 0 ? round2(acc.weightedP99Sum / acc.totalSpans) : 0;
      const rpm = round1(acc.totalSpans / windowMinutes);

      const evaluation = evaluateServiceAnomaly({
        serviceName: acc.label,
        totalSpans: acc.totalSpans,
        errorSpans: acc.errorSpans,
        errorRate,
        p50LatencyMs,
        p95LatencyMs,
        p99LatencyMs,
      });

      let healthStatus: ServiceHealthStatus = 'HEALTHY';
      const breachReasons = [...evaluation.reasons];
      if (evaluation.isBreached) {
        healthStatus = 'BREACH';
      } else if (errorRate >= 1 || p99LatencyMs >= 1400) {
        healthStatus = 'DEGRADED';
        if (errorRate >= 1) {
          breachReasons.push(`Elevated error rate (${errorRate.toFixed(1)}%)`);
        }
        if (p99LatencyMs >= 1400) {
          breachReasons.push(`Elevated P99 latency (${p99LatencyMs.toFixed(0)}ms)`);
        }
      }

      nodeMap.set(acc.id, {
        id: acc.id,
        label: acc.label,
        type: acc.type,
        totalSpans: acc.totalSpans,
        errorSpans: acc.errorSpans,
        rpm,
        errorRate,
        p50LatencyMs,
        p95LatencyMs,
        p99LatencyMs,
        healthStatus,
        breachReasons,
        activeIncidentCount: 0,
        sampleTraceId: acc.sampleTraceId,
        isVirtual: true,
        dbSystem: acc.dbSystem,
      });
    }
  }

  // 4. Blast-radius propagation: upstream callers of BREACH nodes/edges become DEGRADED if currently HEALTHY
  const edges = Array.from(edgeMap.values());
  for (const edge of edges) {
    const sourceNode = nodeMap.get(edge.source);
    const targetNode = nodeMap.get(edge.target);
    if (!sourceNode || !targetNode) continue;

    if (
      sourceNode.healthStatus === 'HEALTHY' &&
      (targetNode.healthStatus === 'BREACH' || edge.status === 'BREACH')
    ) {
      sourceNode.healthStatus = 'DEGRADED';
      sourceNode.breachReasons.push(
        `Downstream dependency "${targetNode.label}" is experiencing a ${targetNode.healthStatus === 'BREACH' ? 'breach' : 'high-error edge'}`,
      );
    }
  }

  const nodes = Array.from(nodeMap.values()).sort((a, b) => {
    const rank = (s: ServiceHealthStatus) =>
      s === 'BREACH' ? 0 : s === 'DEGRADED' ? 1 : 2;
    const diff = rank(a.healthStatus) - rank(b.healthStatus);
    if (diff !== 0) return diff;
    return b.rpm - a.rpm;
  });

  // Compute summary over real service nodes for throughput/error rate (avoid double-counting virtual DB spans)
  const realNodes = nodes.filter((n) => !n.isVirtual);
  const totalRealSpans = realNodes.reduce((sum, n) => sum + n.totalSpans, 0);
  const totalRealErrors = realNodes.reduce((sum, n) => sum + n.errorSpans, 0);

  const summary: ServiceMapSummary = {
    totalNodes: nodes.length,
    totalEdges: edges.length,
    healthyCount: nodes.filter((n) => n.healthStatus === 'HEALTHY').length,
    degradedCount: nodes.filter((n) => n.healthStatus === 'DEGRADED').length,
    breachCount: nodes.filter((n) => n.healthStatus === 'BREACH').length,
    totalRpm: round1(totalRealSpans / windowMinutes),
    globalErrorRate:
      totalRealSpans > 0 ? round2((totalRealErrors / totalRealSpans) * 100) : 0,
  };

  return {
    windowMinutes,
    generatedAt: new Date().toISOString(),
    projectId: input.projectId,
    includeExternal: input.includeExternal,
    nodes,
    edges,
    summary,
  };
}
