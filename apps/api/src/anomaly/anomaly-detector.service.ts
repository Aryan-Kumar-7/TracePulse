import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ClickHouseService } from '../clickhouse/clickhouse.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  AnomalyEvaluation,
  AnomalyThresholds,
  DEFAULT_ANOMALY_THRESHOLDS,
  ServiceMetrics,
} from './anomaly.types';
import { evaluateServiceAnomaly } from './anomaly-evaluator';
import { Incident } from '@prisma/client';
import { RcaService } from '../rca/rca.service';
import { NotificationEngineService } from '../notifications/notification-engine.service';
import {
  buildClickHouseProjectScopeSql,
  ClickHouseProjectScope,
} from '../rca/trace-search-query';

export interface ClickHouseMetricsRow {
  project_id?: string;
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

@Injectable()
export class AnomalyDetectorService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AnomalyDetectorService.name);
  private warmupTimer: NodeJS.Timeout | null = null;
  private checkInterval: NodeJS.Timeout | null = null;
  private isChecking = false;
  private isDestroyed = false;

  constructor(
    private readonly clickhouseService: ClickHouseService,
    private readonly prisma: PrismaService,
    private readonly rcaService: RcaService,
    private readonly notificationEngine: NotificationEngineService,
  ) {}

  onModuleInit() {
    this.isDestroyed = false;

    if (process.env.NODE_ENV === 'test' || process.env.VITEST) {
      return;
    }

    this.logger.log('Starting Anomaly & Regression Detection service (evaluating every 30s)...');

    // Run first check after a brief warmup delay (5s), then every 30s
    this.warmupTimer = setTimeout(() => {
      this.warmupTimer = null;
      if (this.isDestroyed) return;
      this.runCheck().catch((err) =>
        this.logger.error(`Initial anomaly check failed: ${err?.message || err}`),
      );
    }, 5000);

    this.checkInterval = setInterval(() => {
      if (this.isDestroyed) return;
      this.runCheck().catch((err) =>
        this.logger.error(`Scheduled anomaly check failed: ${err?.message || err}`),
      );
    }, 30_000);
  }

  onModuleDestroy() {
    this.isDestroyed = true;
    if (this.warmupTimer) {
      clearTimeout(this.warmupTimer);
      this.warmupTimer = null;
    }
    if (this.checkInterval) {
      clearInterval(this.checkInterval);
      this.checkInterval = null;
    }
    this.logger.log('Anomaly Detection service stopped.');
  }

  /**
   * Fetches or provisions the default Project entity in PostgreSQL.
   */
  async getOrCreateDefaultProject() {
    let project = await this.prisma.project.findFirst();
    if (!project) {
      let user = await this.prisma.user.findFirst();
      if (!user) {
        user = await this.prisma.user.create({
          data: {
            email: 'admin@tracepulse.internal',
            name: 'TracePulse Admin',
            role: 'ADMIN',
          },
        });
      }

      project = await this.prisma.project.create({
        data: {
          name: 'TracePulse Core',
          slug: 'default',
          ownerId: user.id,
        },
      });
      this.logger.log(`Created default Project (${project.id}) for incident management.`);
    }
    return project;
  }

  /**
   * Queries ClickHouse for moving-window metrics over the last N minutes.
   * Groups by (resolved_project_id, service_name) using the `project_id` column
   * with safe fallback to `attributes['project.id']` for pre-migration spans.
   */
  async queryMovingWindowMetrics(
    windowMinutes = 5,
    projectIdOrScope?: string | ClickHouseProjectScope,
  ): Promise<ServiceMetrics[]> {
    const safeMinutes = Math.min(Math.max(Math.floor(windowMinutes) || 5, 1), 1440);
    const queryParams: Record<string, unknown> = { minutes: safeMinutes };

    let projectFilterSql = '';
    if (typeof projectIdOrScope === 'string') {
      const trimmed = projectIdOrScope.trim();
      if (trimmed) {
        projectFilterSql = buildClickHouseProjectScopeSql(
          { projectIds: [trimmed], includeLegacyDefault: false },
          queryParams,
          'metrics',
        );
      }
    } else if (projectIdOrScope) {
      if (projectIdOrScope.projectIds.length === 0) {
        return [];
      }
      projectFilterSql = buildClickHouseProjectScopeSql(
        projectIdOrScope,
        queryParams,
        'metrics',
      );
    }

    const query = `
      SELECT
        multiIf(
          project_id != '' AND project_id != 'default', project_id,
          attributes['project.id'] != '', attributes['project.id'],
          'default'
        ) AS project_id,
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
      WHERE start_time >= now() - INTERVAL {minutes:UInt32} MINUTE
        ${projectFilterSql}
      GROUP BY project_id, service_name
      HAVING total_spans >= 1
      ORDER BY error_rate DESC, p99_latency_ms DESC
    `;

    try {
      const res = await this.clickhouseService.getClient().query({
        query,
        query_params: queryParams,
        format: 'JSONEachRow',
      });
      const rows = (await res.json()) as ClickHouseMetricsRow[];

      return rows.map((r) => {
        const sampleTraceId =
          r.sample_error_trace_id &&
          r.sample_error_trace_id !== '00000000-0000-0000-0000-000000000000'
            ? r.sample_error_trace_id
            : r.sample_trace_id;

        const totalSpans = Number(r.total_spans) || 0;
        const errorSpans = Number(r.error_spans) || 0;
        const errorRate = Number(r.error_rate) || 0;
        const p50LatencyMs = Number(r.p50_latency_ms) || 0;
        const p95LatencyMs = Number(r.p95_latency_ms) || 0;
        const p99LatencyMs = Number(r.p99_latency_ms) || 0;
        const throughput = Math.round((totalSpans / safeMinutes) * 10) / 10;
        const rawProjectId = r.project_id ? String(r.project_id).trim() : '';
        const resolvedProjectId =
          rawProjectId && rawProjectId !== 'default' ? rawProjectId : undefined;

        return {
          ...(resolvedProjectId ? { projectId: resolvedProjectId } : {}),
          serviceName: r.service_name,
          service_name: r.service_name,
          totalSpans,
          total_spans: totalSpans,
          errorSpans,
          error_spans: errorSpans,
          errorRate,
          error_rate: errorRate,
          p50LatencyMs,
          p50_latency_ms: p50LatencyMs,
          p95LatencyMs,
          p95_latency_ms: p95LatencyMs,
          p99LatencyMs,
          p99_latency_ms: p99LatencyMs,
          throughput,
          throughputRpm: throughput,
          sampleTraceId,
          sample_trace_id: sampleTraceId,
        };
      });
    } catch (err: any) {
      this.logger.error(
        `Failed to query moving-window metrics from ClickHouse: ${err?.message || err}`,
        err?.stack,
      );
      return [];
    }
  }

  /**
   * Executes anomaly evaluation across monitored services per project and persists open Incidents to PostgreSQL.
   */
  async runCheck(targetProjectId?: string): Promise<{
    evaluatedServices: number;
    anomaliesBreached: number;
    incidents: Incident[];
  }> {
    if (this.isChecking || this.isDestroyed) {
      return { evaluatedServices: 0, anomaliesBreached: 0, incidents: [] };
    }

    this.isChecking = true;
    const incidents: Incident[] = [];

    try {
      const serviceMetricsList = await this.queryMovingWindowMetrics(5, targetProjectId);

      if (serviceMetricsList.length === 0) {
        return { evaluatedServices: 0, anomaliesBreached: 0, incidents: [] };
      }

      // Resolve valid project IDs referenced by spans
      const taggedProjectIds = Array.from(
        new Set(
          serviceMetricsList
            .map((m) => m.projectId)
            .filter((id): id is string => Boolean(id && id.trim().length > 0)),
        ),
      );

      const validProjectIds = new Set<string>();
      if (taggedProjectIds.length > 0 && typeof this.prisma.project.findMany === 'function') {
        const foundProjects = await this.prisma.project.findMany({
          where: { id: { in: taggedProjectIds } },
          select: { id: true },
        });
        for (const p of foundProjects) {
          validProjectIds.add(p.id);
        }
      } else {
        for (const id of taggedProjectIds) {
          validProjectIds.add(id);
        }
      }

      let defaultProjectId: string | null = null;
      const getFallbackProjectId = async () => {
        if (targetProjectId) return targetProjectId;
        if (!defaultProjectId) {
          const def = await this.getOrCreateDefaultProject();
          defaultProjectId = def.id;
        }
        return defaultProjectId;
      };

      // Group metrics by resolved projectId
      const metricsByProject = new Map<string, ServiceMetrics[]>();
      for (const metrics of serviceMetricsList) {
        const resolvedId =
          metrics.projectId && validProjectIds.has(metrics.projectId)
            ? metrics.projectId
            : await getFallbackProjectId();
        const group = metricsByProject.get(resolvedId) || [];
        group.push(metrics);
        metricsByProject.set(resolvedId, group);
      }

      let anomaliesBreachedCount = 0;

      for (const [projectId, projectMetrics] of metricsByProject.entries()) {
        // Check for any service-specific alert rules in PostgreSQL for this project
        const alertRules = await this.prisma.alertRule.findMany({
          where: {
            projectId,
            status: 'ACTIVE',
          },
        });

        const healthyServices: string[] = [];

        for (const metrics of projectMetrics) {
          const customThresholds: Partial<AnomalyThresholds> = {};
          for (const rule of alertRules) {
            if (rule.serviceName === metrics.serviceName) {
              if (rule.metric === 'ERROR_RATE') {
                customThresholds.errorRateThresholdPercent = rule.threshold;
              } else if (rule.metric === 'P99_LATENCY') {
                customThresholds.p99LatencyThresholdMs = rule.threshold;
              } else if (rule.metric === 'P95_LATENCY') {
                customThresholds.p95LatencyThresholdMs = rule.threshold;
              }
            }
          }

          const evaluation = evaluateServiceAnomaly(metrics, customThresholds);

          if (evaluation.isBreached) {
            anomaliesBreachedCount++;
            const incident = await this.handleBreachedAnomaly(projectId, evaluation);
            if (incident) {
              incidents.push(incident);
            }
          } else {
            healthyServices.push(metrics.serviceName);
          }
        }

        if (healthyServices.length > 0) {
          await this.resolveRecoveredIncidents(projectId, healthyServices);
        }
      }

      if (anomaliesBreachedCount > 0) {
        this.logger.warn(
          `Evaluated ${serviceMetricsList.length} services across ${metricsByProject.size} project(s): ${anomaliesBreachedCount} anomaly breach(es) detected.`,
        );
      }

      return {
        evaluatedServices: serviceMetricsList.length,
        anomaliesBreached: anomaliesBreachedCount,
        incidents,
      };
    } finally {
      this.isChecking = false;
    }
  }

  /**
   * Upserts open Incident record in PostgreSQL to avoid duplicates while tracking current metrics.
   */
  private async handleBreachedAnomaly(
    projectId: string,
    evaluation: AnomalyEvaluation,
  ): Promise<Incident | null> {
    try {
      const existingIncident = await this.prisma.incident.findFirst({
        where: {
          projectId,
          serviceName: evaluation.serviceName,
          status: { in: ['OPEN', 'INVESTIGATING'] },
        },
        orderBy: { createdAt: 'desc' },
      });

      if (existingIncident) {
        // Update existing open incident with latest metrics
        const updated = await this.prisma.incident.update({
          where: { id: existingIncident.id },
          data: {
            errorRate: evaluation.metrics.errorRate,
            p99LatencyMs: evaluation.metrics.p99LatencyMs,
            summary: evaluation.summary,
            updatedAt: new Date(),
          },
        });

        // If the incident has not had an AI RCA post-mortem synthesized yet, trigger it now
        if (
          !existingIncident.rootCauseMarkdown ||
          existingIncident.rootCauseMarkdown.includes('Auto-created by TracePulse')
        ) {
          this.rcaService
            .diagnoseIncident(
              existingIncident.id,
              evaluation.metrics.sampleTraceId || existingIncident.traceId || undefined,
            )
            .catch((err) => {
              this.logger.error(
                `Automated RCA diagnosis failed for existing incident ${existingIncident.id}: ${err?.message || err}`,
              );
              void this.notificationEngine
                .dispatchIncidentOpenedAlert(updated)
                .catch(() => {});
            });
        }

        return updated;
      }

      // Create new open Incident
      const created = await this.prisma.incident.create({
        data: {
          projectId,
          serviceName: evaluation.serviceName,
          traceId: evaluation.metrics.sampleTraceId || null,
          errorRate: evaluation.metrics.errorRate,
          p99LatencyMs: evaluation.metrics.p99LatencyMs,
          summary: evaluation.summary,
          rootCauseMarkdown: `### 🚨 Incident Diagnostic Snapshot
- **Service Affected:** \`${evaluation.serviceName}\`
- **Evaluation Window:** 5 Minutes Moving Average
- **Breach Triggers:**
${evaluation.reasons.map((r) => `  - ${r}`).join('\n')}
- **Telemetry Metrics:**
  - **Error Rate:** ${evaluation.metrics.errorRate}%
  - **P99 Latency:** ${evaluation.metrics.p99LatencyMs}ms
  - **P95 Latency:** ${evaluation.metrics.p95LatencyMs}ms
  - **P50 Latency:** ${evaluation.metrics.p50LatencyMs}ms
  - **Sample Volume:** ${evaluation.metrics.totalSpans} spans

*Auto-created by TracePulse Anomaly Detector. AI Root Cause Analysis (Phase 3) will synthesize span waterfall.*`,
          status: 'OPEN',
        },
      });

      this.logger.warn(
        `🚨 [INCIDENT CREATED] ${created.id} for service "${evaluation.serviceName}": ${evaluation.summary}`,
      );

      // Asynchronously trigger AI Root-Cause Analysis diagnosis without blocking the detection loop
      this.rcaService
        .diagnoseIncident(created.id, created.traceId || undefined)
        .catch((err) => {
          this.logger.error(
            `Automated RCA diagnosis failed for incident ${created.id}: ${err?.message || err}`,
          );
          // Fallback: ensure alert still dispatches even if RCA diagnosis throws
          void this.notificationEngine
            .dispatchIncidentOpenedAlert(created)
            .catch(() => {});
        });

      return created;
    } catch (err: any) {
      this.logger.error(
        `Failed to persist incident for ${evaluation.serviceName}: ${err?.message || err}`,
        err?.stack,
      );
      return null;
    }
  }

  /**
   * Auto-resolves OPEN/INVESTIGATING incidents when the service reports healthy moving-window metrics.
   */
  private async resolveRecoveredIncidents(
    projectId: string,
    healthyServices: string[],
  ): Promise<void> {
    try {
      const openIncidents = await this.prisma.incident.findMany({
        where: {
          projectId,
          serviceName: { in: healthyServices },
          status: { in: ['OPEN', 'INVESTIGATING'] },
        },
        include: {
          project: {
            select: { id: true, name: true, slug: true },
          },
        },
      });

      for (const incident of openIncidents) {
        const resolved = await this.prisma.incident.update({
          where: { id: incident.id },
          data: {
            status: 'RESOLVED',
            resolvedAt: new Date(),
            updatedAt: new Date(),
          },
          include: {
            project: {
              select: { id: true, name: true, slug: true },
            },
          },
        });

        this.logger.log(
          `✅ [INCIDENT AUTO-RESOLVED] ${resolved.id} for service "${resolved.serviceName}" after metrics returned within thresholds.`,
        );

        void this.notificationEngine
          .dispatchIncidentResolvedAlert(resolved)
          .catch((err) =>
            this.logger.error(
              `Failed to dispatch auto-resolved alert for incident ${resolved.id}: ${err?.message || err}`,
            ),
          );
      }
    } catch (err: any) {
      this.logger.error(
        `Failed to evaluate incident recovery for project ${projectId}: ${err?.message || err}`,
      );
    }
  }
}
