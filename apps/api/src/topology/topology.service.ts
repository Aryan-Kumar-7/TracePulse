import {
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ServiceMapResponse, TopologyWindowMinutes } from '@tracepulse/shared';
import { ClickHouseService } from '../clickhouse/clickhouse.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  buildServiceTopologyGraph,
  ClickHouseTopologyEdgeRow,
  ClickHouseTopologyServiceRow,
  ClickHouseVirtualDependencyRow,
} from './topology.graph';

const ALLOWED_WINDOWS: TopologyWindowMinutes[] = [5, 15, 60, 1440];

export function normalizeTopologyWindow(minutes?: number): TopologyWindowMinutes {
  if (!minutes || !Number.isFinite(minutes)) return 15;
  if (ALLOWED_WINDOWS.includes(minutes as TopologyWindowMinutes)) {
    return minutes as TopologyWindowMinutes;
  }
  if (minutes <= 5) return 5;
  if (minutes <= 15) return 15;
  if (minutes <= 60) return 60;
  return 1440;
}

@Injectable()
export class TopologyService {
  private readonly logger = new Logger(TopologyService.name);

  constructor(
    private readonly clickhouseService: ClickHouseService,
    private readonly prisma: PrismaService,
  ) {}

  async getServiceMap(params: {
    userId: string;
    minutes?: number;
    projectId?: string;
    includeExternal?: boolean;
  }): Promise<ServiceMapResponse> {
    const windowMinutes = normalizeTopologyWindow(params.minutes);
    const includeExternal = params.includeExternal ?? true;

    const {
      resolvedProjectId,
      projectIdsForPrisma,
      includeUntaggedSpans,
      isPrimaryProject,
    } = await this.resolveProjectScope(params.userId, params.projectId);

    let spanProjectFilter = this.buildClickHouseProjectFilter(
      resolvedProjectId,
      includeUntaggedSpans,
    );

    const queryParams: Record<string, unknown> = {
      windowMinutes,
      parentWindowMinutes: windowMinutes + 1,
      ...(resolvedProjectId ? { projectId: resolvedProjectId } : {}),
    };

    let serviceRows = await this.queryServiceMetrics(spanProjectFilter, queryParams);

    // If the user's primary project has no project-scoped spans yet, gracefully fall back
    // to the global default project (used by unauthenticated OTLP traffic / pnpm simulate).
    let effectivePrismaProjectIds = projectIdsForPrisma;
    if (serviceRows.length === 0 && isPrimaryProject && resolvedProjectId) {
      const globalDefaultProject = await this.prisma.project.findFirst({
        orderBy: { createdAt: 'asc' },
        select: { id: true },
      });

      if (globalDefaultProject && globalDefaultProject.id !== resolvedProjectId) {
        queryParams.projectId = globalDefaultProject.id;
        spanProjectFilter = this.buildClickHouseProjectFilter(
          globalDefaultProject.id,
          true,
        );
        serviceRows = await this.queryServiceMetrics(spanProjectFilter, queryParams);
        if (serviceRows.length > 0) {
          effectivePrismaProjectIds = Array.from(
            new Set([...projectIdsForPrisma, globalDefaultProject.id]),
          );
        }
      }
    }

    const [edgeRows, virtualRows, alertRules, openIncidents] =
      await Promise.all([
        this.queryServiceEdges(spanProjectFilter, queryParams),
        includeExternal
          ? this.queryVirtualDependencies(spanProjectFilter, queryParams)
          : Promise.resolve([]),
        effectivePrismaProjectIds.length > 0
          ? this.prisma.alertRule.findMany({
              where: {
                projectId: { in: effectivePrismaProjectIds },
                status: 'ACTIVE',
              },
              select: { serviceName: true, metric: true, threshold: true },
            })
          : Promise.resolve([]),
        effectivePrismaProjectIds.length > 0
          ? this.prisma.incident.groupBy({
              by: ['serviceName'],
              where: {
                projectId: { in: effectivePrismaProjectIds },
                status: { in: ['OPEN', 'INVESTIGATING'] },
              },
              _count: { _all: true },
            })
          : Promise.resolve([]),
      ]);

    const openIncidentCounts: Record<string, number> = {};
    for (const row of openIncidents) {
      openIncidentCounts[row.serviceName] = row._count._all;
    }

    return buildServiceTopologyGraph({
      windowMinutes,
      projectId: resolvedProjectId,
      includeExternal,
      serviceRows,
      edgeRows,
      virtualRows,
      alertRules,
      openIncidentCounts,
    });
  }

  private async resolveProjectScope(
    userId: string,
    requestedProjectId?: string,
  ): Promise<{
    resolvedProjectId: string | null;
    projectIdsForPrisma: string[];
    includeUntaggedSpans: boolean;
    isPrimaryProject: boolean;
  }> {
    if (requestedProjectId) {
      const project = await this.prisma.project.findUnique({
        where: { id: requestedProjectId },
        select: { id: true, slug: true, ownerId: true },
      });

      if (!project) {
        throw new NotFoundException(
          `Project with ID "${requestedProjectId}" not found.`,
        );
      }

      if (project.ownerId !== userId) {
        throw new ForbiddenException(
          'You do not have permission to view topology for this project.',
        );
      }

      // Allow legacy untagged ClickHouse spans if this is the user's primary/oldest project
      const oldestProject = await this.prisma.project.findFirst({
        where: { ownerId: userId },
        orderBy: { createdAt: 'asc' },
        select: { id: true },
      });

      const isPrimaryProject =
        oldestProject?.id === project.id ||
        project.slug === 'default' ||
        project.slug === 'default-project';

      return {
        resolvedProjectId: project.id,
        projectIdsForPrisma: [project.id],
        includeUntaggedSpans: isPrimaryProject,
        isPrimaryProject,
      };
    }

    const userProjects = await this.prisma.project.findMany({
      where: { ownerId: userId },
      orderBy: { createdAt: 'asc' },
      select: { id: true },
    });

    return {
      resolvedProjectId: userProjects[0]?.id ?? null,
      projectIdsForPrisma: userProjects.map((p) => p.id),
      includeUntaggedSpans: true,
      isPrimaryProject: true,
    };
  }

  private buildClickHouseProjectFilter(
    projectId: string | null,
    includeUntaggedSpans: boolean,
  ): string {
    if (!projectId) return '';
    if (includeUntaggedSpans) {
      return `AND (project_id = {projectId:String} OR (project_id IN ('default', '') AND attributes['project.id'] IN ('', 'default', {projectId:String})))`;
    }
    return `AND (project_id = {projectId:String} OR (project_id IN ('default', '') AND attributes['project.id'] = {projectId:String}))`;
  }

  private async queryServiceMetrics(
    projectFilterSql: string,
    queryParams: Record<string, unknown>,
  ): Promise<ClickHouseTopologyServiceRow[]> {
    const query = `
      SELECT
        service_name,
        count() AS total_spans,
        countIf(status_code = 'ERROR') AS error_spans,
        round((error_spans / total_spans) * 100, 2) AS error_rate,
        round(quantile(0.50)(duration_ms), 2) AS p50_latency_ms,
        round(quantile(0.95)(duration_ms), 2) AS p95_latency_ms,
        round(quantile(0.99)(duration_ms), 2) AS p99_latency_ms,
        anyIf(trace_id, status_code = 'ERROR') AS sample_error_trace_id,
        any(trace_id) AS sample_trace_id
      FROM default.spans
      WHERE start_time >= now() - INTERVAL {windowMinutes:UInt32} MINUTE
        ${projectFilterSql}
      GROUP BY service_name
      HAVING total_spans >= 1
      SETTINGS max_execution_time = 5
    `;

    try {
      const res = await this.clickhouseService.getClient().query({
        query,
        query_params: queryParams,
        format: 'JSONEachRow',
      });
      return (await res.json()) as ClickHouseTopologyServiceRow[];
    } catch (err: any) {
      this.logger.error(
        `Failed to query topology service metrics: ${err?.message || err}`,
        err?.stack,
      );
      return [];
    }
  }

  private async queryServiceEdges(
    projectFilterSql: string,
    queryParams: Record<string, unknown>,
  ): Promise<ClickHouseTopologyEdgeRow[]> {
    const query = `
      SELECT
        p.service_name AS source,
        c.service_name AS target,
        count() AS call_count,
        countIf(c.status_code = 'ERROR') AS error_count,
        round(avg(c.duration_ms), 2) AS avg_duration_ms,
        round(quantile(0.95)(c.duration_ms), 2) AS p95_duration_ms
      FROM (
        SELECT trace_id, span_id, service_name
        FROM default.spans
        WHERE start_time >= now() - INTERVAL {parentWindowMinutes:UInt32} MINUTE
          ${projectFilterSql}
      ) AS p
      INNER JOIN (
        SELECT trace_id, parent_span_id, service_name, duration_ms, status_code
        FROM default.spans
        WHERE start_time >= now() - INTERVAL {windowMinutes:UInt32} MINUTE
          AND parent_span_id != ''
          AND parent_span_id != '0000000000000000'
          ${projectFilterSql}
      ) AS c
        ON p.trace_id = c.trace_id AND p.span_id = c.parent_span_id
      WHERE p.service_name != c.service_name
      GROUP BY source, target
      HAVING call_count >= 1
      SETTINGS max_execution_time = 5
    `;

    try {
      const res = await this.clickhouseService.getClient().query({
        query,
        query_params: queryParams,
        format: 'JSONEachRow',
      });
      return (await res.json()) as ClickHouseTopologyEdgeRow[];
    } catch (err: any) {
      this.logger.error(
        `Failed to query topology service edges: ${err?.message || err}`,
        err?.stack,
      );
      return [];
    }
  }

  private async queryVirtualDependencies(
    projectFilterSql: string,
    queryParams: Record<string, unknown>,
  ): Promise<ClickHouseVirtualDependencyRow[]> {
    const query = `
      SELECT
        service_name AS source,
        attributes['db.system'] AS db_system,
        attributes['db.name'] AS db_name,
        attributes['messaging.system'] AS messaging_system,
        attributes['peer.service'] AS peer_service,
        coalesce(
          nullIf(attributes['server.address'], ''),
          nullIf(attributes['net.peer.name'], ''),
          nullIf(attributes['http.host'], '')
        ) AS peer_host,
        count() AS call_count,
        countIf(status_code = 'ERROR') AS error_count,
        round(avg(duration_ms), 2) AS avg_duration_ms,
        round(quantile(0.50)(duration_ms), 2) AS p50_duration_ms,
        round(quantile(0.95)(duration_ms), 2) AS p95_duration_ms,
        round(quantile(0.99)(duration_ms), 2) AS p99_duration_ms,
        anyIf(trace_id, status_code = 'ERROR') AS sample_error_trace_id,
        any(trace_id) AS sample_trace_id
      FROM default.spans
      WHERE start_time >= now() - INTERVAL {windowMinutes:UInt32} MINUTE
        AND kind IN ('CLIENT', 'PRODUCER')
        AND (
          attributes['db.system'] != ''
          OR attributes['messaging.system'] != ''
          OR attributes['peer.service'] != ''
          OR attributes['server.address'] != ''
          OR attributes['net.peer.name'] != ''
          OR attributes['http.host'] != ''
        )
        ${projectFilterSql}
      GROUP BY source, db_system, db_name, messaging_system, peer_service, peer_host
      HAVING call_count >= 1
      SETTINGS max_execution_time = 5
    `;

    try {
      const res = await this.clickhouseService.getClient().query({
        query,
        query_params: queryParams,
        format: 'JSONEachRow',
      });
      return (await res.json()) as ClickHouseVirtualDependencyRow[];
    } catch (err: any) {
      this.logger.error(
        `Failed to query topology virtual dependencies: ${err?.message || err}`,
        err?.stack,
      );
      return [];
    }
  }
}
