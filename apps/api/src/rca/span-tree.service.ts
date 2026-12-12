import { Injectable, Logger } from '@nestjs/common';
import { ClickHouseService } from '../clickhouse/clickhouse.service';
import {
  SpanTreeNode,
  SpanTree,
  CriticalFailurePath,
  FailureClassification,
  NormalizedSpan,
  TraceSearchItem,
  TraceSearchResponse,
} from '@tracepulse/shared';
import {
  buildClickHouseProjectScopeSql,
  buildTraceSearchQueries,
  ClickHouseProjectScope,
  TraceSearchFilterInput,
} from './trace-search-query';
import {
  buildSpanTree,
  extractCriticalFailurePath,
  formatSpanTreeAscii,
  isSpanFailing,
} from './span-tree.builder';

export interface RawClickHouseSpan {
  trace_id: string;
  span_id: string;
  parent_span_id: string;
  service_name: string;
  name: string;
  kind: string;
  start_time: string;
  end_time: string;
  duration_ms: number | string;
  status_code: string;
  status_message?: string;
  attributes?: Record<string, string>;
  'events_nested.time'?: string[];
  'events_nested.name'?: string[];
  'events_nested.attributes'?: Record<string, string>[];
  [key: string]: any;
}

/**
 * Ensures 32-char hex trace ID is formatted as an RFC 4122 8-4-4-4-12 UUID string
 * so ClickHouse UUID queries match natively.
 */
export function normalizeTraceIdToUuid(id: string): string {
  if (!id) return '00000000-0000-0000-0000-000000000000';
  const clean = id.replace(/[^a-fA-F0-9]/g, '').padEnd(32, '0').slice(0, 32);
  return `${clean.slice(0, 8)}-${clean.slice(8, 12)}-${clean.slice(12, 16)}-${clean.slice(16, 20)}-${clean.slice(20, 32)}`.toLowerCase();
}

@Injectable()
export class SpanTreeService {
  private readonly logger = new Logger(SpanTreeService.name);

  constructor(private readonly clickhouseService: ClickHouseService) {}

  /**
   * Queries ClickHouse for all spans belonging to a given trace_id (optionally scoped by project).
   */
  async getTraceSpans(
    traceId: string,
    scope?: ClickHouseProjectScope,
  ): Promise<RawClickHouseSpan[]> {
    if (scope && scope.projectIds.length === 0) {
      return [];
    }

    const formattedTraceId = normalizeTraceIdToUuid(traceId);
    const queryParams: Record<string, unknown> = { traceId: formattedTraceId };
    const projectFilterSql = scope
      ? buildClickHouseProjectScopeSql(scope, queryParams, 'trace')
      : '';

    const query = `
      SELECT
        trace_id,
        span_id,
        parent_span_id,
        service_name,
        name,
        kind,
        start_time,
        end_time,
        duration_ms,
        status_code,
        status_message,
        attributes,
        events_nested.time,
        events_nested.name,
        events_nested.attributes
      FROM default.spans
      WHERE trace_id = {traceId:UUID}
        ${projectFilterSql}
      ORDER BY start_time ASC
    `;

    try {
      const res = await this.clickhouseService.getClient().query({
        query,
        query_params: queryParams,
        format: 'JSONEachRow',
      });
      return (await res.json()) as RawClickHouseSpan[];
    } catch (err: any) {
      this.logger.error(
        `Failed to fetch trace spans for traceId ${traceId} (${formattedTraceId}): ${err?.message || err}`,
        err?.stack,
      );
      return [];
    }
  }

  isSpanFailing(span: {
    statusCode?: string;
    statusMessage?: string;
    attributes?: Record<string, string>;
  }): boolean {
    return isSpanFailing(span);
  }

  buildSpanTree(spans: (RawClickHouseSpan | NormalizedSpan)[]): SpanTree {
    return buildSpanTree(spans);
  }

  extractCriticalFailurePath(tree: SpanTree): CriticalFailurePath {
    return extractCriticalFailurePath(tree);
  }

  formatSpanTreeAscii(
    tree: SpanTree,
    criticalPath?: CriticalFailurePath,
  ): string {
    return formatSpanTreeAscii(tree, criticalPath);
  }

  /**
   * Queries ClickHouse for a summary list of the most recent traces (scoped by project when provided).
   */
  async getRecentTraces(
    limit = 20,
    scope?: ClickHouseProjectScope,
  ): Promise<
    Array<{
      traceId: string;
      rootService: string;
      rootSpanName: string;
      statusCode: string;
      durationMs: number;
      startTime: string;
      spanCount: number;
    }>
  > {
    if (scope && scope.projectIds.length === 0) {
      return [];
    }

    const safeLimit = Math.min(Math.max(Math.floor(limit) || 20, 1), 100);
    const queryParams: Record<string, unknown> = { limit: safeLimit };
    const projectFilterSql = scope
      ? buildClickHouseProjectScopeSql(scope, queryParams, 'recent')
      : '';

    const query = `
      SELECT
        trace_id,
        argMin(service_name, (if(parent_span_id = '' OR parent_span_id = '0000000000000000', 0, 1), start_time)) AS root_service,
        argMin(name, (if(parent_span_id = '' OR parent_span_id = '0000000000000000', 0, 1), start_time)) AS root_name,
        anyIf(status_code, status_code = 'ERROR') AS error_status,
        any(status_code) AS sample_status,
        round(max(duration_ms), 2) AS max_duration_ms,
        min(start_time) AS trace_start_time,
        count() AS span_count
      FROM default.spans
      WHERE 1 = 1
        ${projectFilterSql}
      GROUP BY trace_id
      ORDER BY trace_start_time DESC
      LIMIT {limit:UInt32}
    `;

    try {
      const res = await this.clickhouseService.getClient().query({
        query,
        query_params: queryParams,
        format: 'JSONEachRow',
      });
      const rows = (await res.json()) as any[];
      return rows.map((r) => ({
        traceId: r.trace_id,
        rootService: r.root_service,
        rootSpanName: r.root_name,
        statusCode: r.error_status || r.sample_status || 'OK',
        durationMs: Number(r.max_duration_ms) || 0,
        startTime: r.trace_start_time,
        spanCount: Number(r.span_count) || 0,
      }));
    } catch (err: any) {
      this.logger.error(`Failed to fetch recent traces: ${err?.message || err}`);
      return [];
    }
  }

  /**
   * Executes parameterized multi-attribute trace search against ClickHouse,
   * returning trace summaries grouped by trace_id with pagination and service facets.
   */
  async searchTraces(
    scope: ClickHouseProjectScope,
    input: TraceSearchFilterInput,
  ): Promise<TraceSearchResponse> {
    const built = buildTraceSearchQueries(scope, input);

    if (scope.projectIds.length === 0) {
      return {
        traces: [],
        availableServices: [],
        limit: built.limit,
        offset: built.offset,
        hasMore: false,
        nextOffset: null,
      };
    }

    try {
      const client = this.clickhouseService.getClient();
      const [tracesRes, servicesRes] = await Promise.all([
        client.query({
          query: built.searchQuery,
          query_params: built.queryParams,
          format: 'JSONEachRow',
        }),
        client.query({
          query: built.servicesQuery,
          query_params: built.queryParams,
          format: 'JSONEachRow',
        }),
      ]);

      const rawRows = (await tracesRes.json()) as any[];
      const rawServices = (await servicesRes.json()) as Array<{ service_name: string }>;

      const hasMore = rawRows.length > built.limit;
      const slicedRows = hasMore ? rawRows.slice(0, built.limit) : rawRows;

      const traces: TraceSearchItem[] = slicedRows.map((r) => ({
        traceId: String(r.trace_id || ''),
        rootService: String(r.root_service || 'unknown-service'),
        rootSpanName: String(r.root_span_name || 'unnamed-span'),
        services: Array.isArray(r.services) ? r.services.map(String) : [],
        statusCode: String(r.trace_status_code || 'OK'),
        durationMs: Number(r.trace_duration_ms) || 0,
        spanCount: Number(r.span_count) || 0,
        errorCount: Number(r.error_count) || 0,
        startTime: String(r.trace_start_time || ''),
      }));

      return {
        traces,
        availableServices: rawServices
          .map((s) => s.service_name)
          .filter((name) => Boolean(name && name.trim())),
        limit: built.limit,
        offset: built.offset,
        hasMore,
        nextOffset: hasMore ? built.offset + built.limit : null,
      };
    } catch (err: any) {
      this.logger.error(
        `Failed to search traces in ClickHouse: ${err?.message || err}`,
        err?.stack,
      );
      return {
        traces: [],
        availableServices: [],
        limit: built.limit,
        offset: built.offset,
        hasMore: false,
        nextOffset: null,
      };
    }
  }

  /**
   * Queries ClickHouse for the most recent error trace belonging to a service
   * (optionally scoped to a specific project).
   */
  async findRecentErrorTraceForService(
    serviceName: string,
    projectId?: string,
  ): Promise<string | null> {
    const queryParams: Record<string, unknown> = { serviceName };
    const projectFilterSql = projectId
      ? buildClickHouseProjectScopeSql(
          { projectIds: [projectId], includeLegacyDefault: false },
          queryParams,
          'errTrace',
        )
      : '';

    const query = `
      SELECT trace_id
      FROM default.spans
      WHERE service_name = {serviceName:String}
        AND status_code = 'ERROR'
        ${projectFilterSql}
      ORDER BY start_time DESC
      LIMIT 1
    `;

    try {
      const res = await this.clickhouseService.getClient().query({
        query,
        query_params: queryParams,
        format: 'JSONEachRow',
      });
      const rows = (await res.json()) as Array<{ trace_id: string }>;
      return rows[0]?.trace_id || null;
    } catch (err: any) {
      this.logger.warn(
        `Failed to find error trace for service ${serviceName}: ${err?.message || err}`,
      );
      return null;
    }
  }
}
