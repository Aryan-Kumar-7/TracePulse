import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ClickHouseService } from '../clickhouse/clickhouse.service';
import { SpanTreeService } from './span-tree.service';
import {
  buildClickHouseProjectScopeSql,
  ClickHouseProjectScope,
} from './trace-search-query';
import { AiDiagnosisService } from './ai-diagnosis.service';
import { GithubService } from '../github/github.service';
import { GithubAppService } from '../github/github-app.service';
import { GithubTargetContext } from '../github/github.types';
import { NotificationEngineService } from '../notifications/notification-engine.service';
import { Incident, IncidentStatus, Deployment } from '@prisma/client';
import { DiagnosisResult, SpanTree, CriticalFailurePath } from '@tracepulse/shared';

export interface StandaloneTraceDiagnosis {
  traceId: string;
  tree: SpanTree;
  criticalPath: CriticalFailurePath;
  asciiTree: string;
  diagnosis: DiagnosisResult;
}

@Injectable()
export class RcaService {
  private readonly logger = new Logger(RcaService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly clickhouseService: ClickHouseService,
    private readonly spanTreeService: SpanTreeService,
    private readonly aiDiagnosisService: AiDiagnosisService,
    private readonly githubService: GithubService,
    private readonly githubAppService: GithubAppService,
    private readonly notificationEngine: NotificationEngineService,
  ) {}

  /**
   * Resolves the active GitHub target context (token, owner, repo) for a project.
   * If the project has a 1-Click GitHub App installation, mints an ephemeral installation token.
   * Otherwise, falls back to the static environment configuration (PAT).
   */
  private async resolveGithubTargetContext(project?: {
    githubInstallationId?: number | null;
    githubRepoOwner?: string | null;
    githubRepoName?: string | null;
    githubDefaultBranch?: string | null;
  } | null): Promise<GithubTargetContext> {
    const branch = project?.githubDefaultBranch || 'main';
    if (project?.githubInstallationId && this.githubAppService.isAppConfigured()) {
      try {
        const token = await this.githubAppService.getInstallationAccessToken(
          project.githubInstallationId,
        );
        return {
          token,
          owner: project.githubRepoOwner || undefined,
          repo: project.githubRepoName || undefined,
          branch,
        };
      } catch (err: any) {
        this.logger.warn(
          `Failed to mint GitHub App installation token for installation ${project.githubInstallationId}: ${err?.message || err}. Falling back to default credentials.`,
        );
      }
    }

    return {
      owner: project?.githubRepoOwner || undefined,
      repo: project?.githubRepoName || undefined,
      branch,
    };
  }

  /**
   * Finds the most likely suspect deployment within the 60-minute window prior to an incident.
   * Prefers matching serviceName and production environment, then most recent deployedAt.
   */
  async findSuspectDeployment(
    projectId: string,
    incidentCreatedAt: Date,
    serviceName: string,
  ): Promise<{ deployment: Deployment; lagMinutes: number } | null> {
    if (!this.prisma.deployment?.findMany) {
      return null;
    }

    const windowStart = new Date(incidentCreatedAt.getTime() - 60 * 60 * 1000);
    const candidates = await this.prisma.deployment.findMany({
      where: {
        projectId,
        deployedAt: {
          gte: windowStart,
          lte: incidentCreatedAt,
        },
        status: {
          not: 'CANCELED',
        },
      },
      orderBy: { deployedAt: 'desc' },
      take: 25,
    });

    if (!candidates || candidates.length === 0) {
      return null;
    }

    const targetService = serviceName.trim().toLowerCase();
    const scored = candidates
      .map((dep) => {
        let score = 0;
        const depService = dep.serviceName.trim().toLowerCase();
        if (depService === targetService) {
          score += 100;
        } else if (
          targetService &&
          (depService.includes(targetService) || targetService.includes(depService))
        ) {
          score += 50;
        }
        if (dep.environment.toLowerCase() === 'production') {
          score += 20;
        }
        if (dep.status === 'READY' || dep.status === 'FAILED') {
          score += 10;
        }
        return { dep, score };
      })
      .sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        return b.dep.deployedAt.getTime() - a.dep.deployedAt.getTime();
      });

    const chosen = scored[0].dep;
    const lagMinutes = Math.max(
      0,
      Math.round(
        (incidentCreatedAt.getTime() - chosen.deployedAt.getTime()) / 60000,
      ),
    );

    return { deployment: chosen, lagMinutes };
  }

  /**
   * Diagnoses an incident by finding its trace, reconstructing the span tree,
   * isolating the critical failure path, and running AI diagnosis.
   * Persists the synthesized post-mortem and executive summary back into PostgreSQL.
   */
  async diagnoseIncident(
    incidentId: string,
    traceIdOverride?: string,
  ): Promise<Incident> {
    const incident = await this.prisma.incident.findUnique({
      where: { id: incidentId },
      include: {
        project: {
          select: {
            id: true,
            name: true,
            slug: true,
            githubInstallationId: true,
            githubRepoOwner: true,
            githubRepoName: true,
            githubDefaultBranch: true,
          },
        },
        suspectDeployment: true,
      },
    });

    if (!incident) {
      throw new NotFoundException(`Incident with ID "${incidentId}" not found.`);
    }

    const targetContext = await this.resolveGithubTargetContext(incident.project);

    // Correlate suspect commit from GitHub if not already tagged
    let suspectCommit = incident.suspectCommitSha
      ? {
          sha: incident.suspectCommitSha,
          message: incident.suspectCommitMessage || '',
          author: incident.suspectCommitAuthor || '',
          url: incident.suspectCommitUrl || '',
        }
      : null;

    if (!suspectCommit) {
      try {
        const found = await this.githubService.findSuspectCommit(
          incident.createdAt,
          60,
          targetContext,
        );
        if (found) {
          suspectCommit = {
            sha: found.sha,
            message: found.message,
            author: found.authorName,
            url: found.url,
          };
          this.logger.log(
            `Correlated suspect commit ${found.shortSha} ("${found.message}") for incident ${incident.id}`,
          );
        }
      } catch (err: any) {
        this.logger.warn(
          `Suspect commit correlation failed for incident ${incident.id}: ${err?.message || err}`,
        );
      }
    }

    // Correlate suspect cloud deployment (Render / Vercel / Custom) within 60m prior to incident
    let suspectDeployment = incident.suspectDeployment
      ? {
          deployment: incident.suspectDeployment,
          lagMinutes:
            incident.deployLagMinutes ??
            Math.max(
              0,
              Math.round(
                (incident.createdAt.getTime() -
                  incident.suspectDeployment.deployedAt.getTime()) /
                  60000,
              ),
            ),
        }
      : null;

    if (!suspectDeployment) {
      try {
        suspectDeployment = await this.findSuspectDeployment(
          incident.projectId,
          incident.createdAt,
          incident.serviceName,
        );
        if (suspectDeployment) {
          this.logger.log(
            `Correlated suspect deployment ${suspectDeployment.deployment.provider} ${suspectDeployment.deployment.externalDeployId} (${suspectDeployment.lagMinutes}m prior) for incident ${incident.id}`,
          );
        }
      } catch (err: any) {
        this.logger.warn(
          `Suspect deployment correlation failed for incident ${incident.id}: ${err?.message || err}`,
        );
      }
    }

    let traceId = traceIdOverride || incident.traceId;

    // If no traceId on incident record, sample the most recent error trace from ClickHouse for this service & project
    if (!traceId) {
      traceId = await this.findRecentErrorTraceForService(
        incident.serviceName,
        incident.projectId,
      );
    }

    if (!traceId) {
      this.logger.warn(
        `No trace found in ClickHouse for service "${incident.serviceName}". Synthesizing metric-level report.`,
      );
      // Metric-level diagnosis fallback
      const fallbackReport = `# 🚨 Incident Diagnostic Report: ${incident.serviceName}
## Executive Summary & Severity
[P2 - Metric Breach] Service \`${incident.serviceName}\` breached anomaly thresholds with Error Rate of ${incident.errorRate}% and P99 Latency of ${incident.p99LatencyMs}ms.

## Failing Service & Endpoint/Query
- **Service:** \`${incident.serviceName}\`
- **Notice:** No sampled trace was recorded in the analytical window.

## Root Cause Analysis
Traffic volume or error rate spiked beyond safe operating bounds. ClickHouse recorded elevated error counts without a correlated trace payload.${
        suspectCommit
          ? `\n- **Suspect Commit:** [${suspectCommit.sha.slice(0, 7)}](${suspectCommit.url}) - "${suspectCommit.message}" by @${suspectCommit.author}`
          : ''
      }${
        suspectDeployment
          ? `\n- **Suspect Deployment:** Occurred ${suspectDeployment.lagMinutes}m after ${suspectDeployment.deployment.provider} ${suspectDeployment.deployment.environment} deploy \`${suspectDeployment.deployment.externalDeployId}\`${suspectDeployment.deployment.branch ? ` on branch \`${suspectDeployment.deployment.branch}\`` : ''}${suspectDeployment.deployment.commitAuthor ? ` by @${suspectDeployment.deployment.commitAuthor}` : ''}`
          : ''
      }

## Remediation & Action Items
1. Validate connectivity from \`${incident.serviceName}\` to TracePulse Ingestion Gateway.
2. Check upstream load balancer and container CPU/memory resource utilization.
3. Review application error logs during the incident window.`;

      const fallbackSeverity = this.notificationEngine.deriveIncidentSeverity(
        incident,
      );

      const updatedFallback = await this.prisma.incident.update({
        where: { id: incident.id },
        data: {
          rootCauseMarkdown: fallbackReport,
          severity: fallbackSeverity,
          suspectCommitSha: suspectCommit?.sha || incident.suspectCommitSha,
          suspectCommitMessage: suspectCommit?.message || incident.suspectCommitMessage,
          suspectCommitAuthor: suspectCommit?.author || incident.suspectCommitAuthor,
          suspectCommitUrl: suspectCommit?.url || incident.suspectCommitUrl,
          suspectDeploymentId:
            suspectDeployment?.deployment.id || incident.suspectDeploymentId,
          deployLagMinutes:
            suspectDeployment?.lagMinutes ?? incident.deployLagMinutes ?? null,
          updatedAt: new Date(),
        },
        include: {
          project: {
            select: { id: true, name: true, slug: true },
          },
          suspectDeployment: true,
        },
      });

      void this.notificationEngine
        .dispatchIncidentOpenedAlert(updatedFallback, fallbackSeverity)
        .catch((err) =>
          this.logger.error(
            `Failed to dispatch incident alert for ${incident.id}: ${err?.message || err}`,
          ),
        );

      return updatedFallback;
    }

    // Fetch spans for trace (scoped to incident's project)
    const isDefaultProject =
      incident.project?.slug === 'default' ||
      incident.project?.slug === 'default-project';
    const spans = await this.spanTreeService.getTraceSpans(traceId, {
      projectIds: [incident.projectId],
      includeLegacyDefault: isDefaultProject,
    });
    const tree = this.spanTreeService.buildSpanTree(spans);
    const criticalPath = this.spanTreeService.extractCriticalFailurePath(tree);
    const asciiTree = this.spanTreeService.formatSpanTreeAscii(tree, criticalPath);

    this.logger.log(
      `Synthesizing AI diagnosis for incident ${incident.id} (service: ${incident.serviceName}, traceId: ${traceId}, totalSpans: ${tree.totalSpans})...`,
    );

    const diagnosis = await this.aiDiagnosisService.synthesizeDiagnosis({
      incidentId: incident.id,
      serviceName: incident.serviceName,
      traceId,
      tree,
      criticalPath,
      asciiTree,
      metrics: {
        errorRate: incident.errorRate,
        p99LatencyMs: incident.p99LatencyMs,
        totalSpans: tree.totalSpans,
      },
      suspectCommit: suspectCommit || undefined,
      suspectDeployment: suspectDeployment
        ? {
            id: suspectDeployment.deployment.id,
            provider: suspectDeployment.deployment.provider,
            externalDeployId: suspectDeployment.deployment.externalDeployId,
            serviceName: suspectDeployment.deployment.serviceName,
            environment: suspectDeployment.deployment.environment,
            status: suspectDeployment.deployment.status,
            commitSha: suspectDeployment.deployment.commitSha,
            commitMessage: suspectDeployment.deployment.commitMessage,
            commitAuthor: suspectDeployment.deployment.commitAuthor,
            branch: suspectDeployment.deployment.branch,
            deployUrl: suspectDeployment.deployment.deployUrl,
            lagMinutes: suspectDeployment.lagMinutes,
          }
        : undefined,
    });

    const resolvedSeverity = this.notificationEngine.deriveIncidentSeverity(
      incident,
      diagnosis.severity,
    );

    const updated = await this.prisma.incident.update({
      where: { id: incident.id },
      data: {
        traceId,
        rootCauseMarkdown: diagnosis.markdown,
        summary: diagnosis.summary || incident.summary,
        severity: resolvedSeverity,
        status: incident.status === 'OPEN' ? 'INVESTIGATING' : incident.status,
        suspectCommitSha: suspectCommit?.sha || incident.suspectCommitSha,
        suspectCommitMessage: suspectCommit?.message || incident.suspectCommitMessage,
        suspectCommitAuthor: suspectCommit?.author || incident.suspectCommitAuthor,
        suspectCommitUrl: suspectCommit?.url || incident.suspectCommitUrl,
        suspectDeploymentId:
          suspectDeployment?.deployment.id || incident.suspectDeploymentId,
        deployLagMinutes:
          suspectDeployment?.lagMinutes ?? incident.deployLagMinutes ?? null,
        updatedAt: new Date(),
      },
      include: {
        project: {
          select: { id: true, name: true, slug: true },
        },
        suspectDeployment: true,
      },
    });

    this.logger.log(
      `Successfully updated incident ${incident.id} with AI post-mortem (provider: ${diagnosis.provider}, severity: ${diagnosis.severity}).`,
    );

    void this.notificationEngine
      .dispatchIncidentOpenedAlert(updated, resolvedSeverity)
      .catch((err) =>
        this.logger.error(
          `Failed to dispatch incident alert for ${incident.id}: ${err?.message || err}`,
        ),
      );

    return updated;
  }

  /**
   * Diagnoses a trace directly without requiring an existing PostgreSQL incident record.
   */
  async diagnoseTrace(
    traceId: string,
    serviceNameHint?: string,
    scope?: ClickHouseProjectScope,
  ): Promise<StandaloneTraceDiagnosis> {
    const spans = await this.spanTreeService.getTraceSpans(traceId, scope);
    const tree = this.spanTreeService.buildSpanTree(spans);
    const criticalPath = this.spanTreeService.extractCriticalFailurePath(tree);
    const asciiTree = this.spanTreeService.formatSpanTreeAscii(tree, criticalPath);

    const serviceName =
      serviceNameHint ||
      criticalPath.rootFailingSpan?.serviceName ||
      tree.rootNodes[0]?.serviceName ||
      'unknown-service';

    const diagnosis = await this.aiDiagnosisService.synthesizeDiagnosis({
      serviceName,
      traceId,
      tree,
      criticalPath,
      asciiTree,
    });

    return {
      traceId,
      tree,
      criticalPath,
      asciiTree,
      diagnosis,
    };
  }

  /**
   * Opens an official GitHub Issue for the specified incident.
   * If an issue has already been opened, returns the existing record idempotently.
   */
  async createGithubIssue(incidentId: string): Promise<Incident> {
    const incident = await this.prisma.incident.findUnique({
      where: { id: incidentId },
      include: {
        project: {
          select: {
            id: true,
            name: true,
            slug: true,
            githubInstallationId: true,
            githubRepoOwner: true,
            githubRepoName: true,
            githubDefaultBranch: true,
          },
        },
        suspectDeployment: true,
      },
    });

    if (!incident) {
      throw new NotFoundException(`Incident with ID "${incidentId}" not found.`);
    }

    // Idempotency: if issue already created, return incident directly
    if (incident.githubIssueUrl && incident.githubIssueNumber) {
      this.logger.log(
        `GitHub Issue #${incident.githubIssueNumber} already exists for incident ${incident.id}.`,
      );
      return incident;
    }

    const targetContext = await this.resolveGithubTargetContext(incident.project);

    if (!this.githubService.isConfigured(targetContext)) {
      throw new Error(
        'GitHub integration is not configured. Please connect a GitHub App in Settings or set GITHUB_TOKEN.',
      );
    }

    const webAppUrl = process.env.WEB_APP_URL || 'http://localhost:3000';
    const traceDeepLink = incident.traceId
      ? `${webAppUrl}/traces?traceId=${incident.traceId}`
      : null;

    const cleanSummary = incident.summary
      ? incident.summary.replace(/^#+\s*/, '').split('\n')[0].trim().slice(0, 100)
      : 'Telemetry Anomaly';

    const title = `[TracePulse Incident] ${incident.serviceName}: ${cleanSummary}`;

    let body = `# 🚨 TracePulse Automated Incident Report\n\n`;
    body += `| Attribute | Value |\n`;
    body += `| :--- | :--- |\n`;
    body += `| **Service** | \`${incident.serviceName}\` |\n`;
    body += `| **Incident ID** | \`${incident.id}\` |\n`;
    body += `| **Status** | \`${incident.status}\` |\n`;
    body += `| **Detected At** | ${incident.createdAt.toISOString()} |\n`;
    body += `| **Error Rate** | **${incident.errorRate}%** |\n`;
    body += `| **P99 Latency** | **${incident.p99LatencyMs}ms** |\n\n`;

    if (incident.suspectCommitSha) {
      const targetBranch = incident.project?.githubDefaultBranch || 'main';
      body += `### 🔍 Correlated Suspect Commit\n`;
      body += `*Pushed to \`${targetBranch}\` in the 60-minute window prior to incident breach:*\n`;
      body += `- **Commit:** [\`${incident.suspectCommitSha.slice(0, 7)}\`](${incident.suspectCommitUrl})\n`;
      body += `- **Author:** ${incident.suspectCommitAuthor || 'Unknown'}\n`;
      body += `- **Message:** "${incident.suspectCommitMessage || 'No commit message'}"\n\n`;
    }

    if (incident.suspectDeployment) {
      const dep = incident.suspectDeployment;
      body += `### 🚀 Correlated Suspect Deployment\n`;
      body += `*Occurred ${incident.deployLagMinutes ?? 0}m after ${dep.provider} ${dep.environment} deploy \`${dep.externalDeployId}\`:*\n`;
      body += `- **Service:** \`${dep.serviceName}\` (${dep.status})\n`;
      if (dep.branch) body += `- **Branch:** \`${dep.branch}\`\n`;
      if (dep.commitAuthor) body += `- **Triggered By:** ${dep.commitAuthor}\n`;
      if (dep.deployUrl) body += `- **Deploy URL:** ${dep.deployUrl}\n`;
      body += `\n`;
    }

    if (traceDeepLink) {
      body += `### 🔗 Distributed Trace Waterfall\n`;
      body += `Direct access to reconstructed span hierarchy and bottleneck analysis:\n`;
      body += `👉 **[Inspect Trace in TracePulse](${traceDeepLink})** (Trace ID: \`${incident.traceId}\`)\n\n`;
    }

    body += `### 🧠 AI Root Cause Analysis & Actionable Remediation\n\n`;
    body += incident.rootCauseMarkdown
      ? incident.rootCauseMarkdown
      : `*AI diagnosis pending or in progress.*\n`;

    body += `\n\n---\n*Automated incident report generated by TracePulse APM.*`;

    const labels = [
      'incident',
      'tracepulse',
      `service:${incident.serviceName}`,
    ];

    const issue = await this.githubService.createIssue(
      {
        title,
        body,
        labels,
      },
      targetContext,
    );

    const updated = await this.prisma.incident.update({
      where: { id: incident.id },
      data: {
        githubIssueNumber: issue.number,
        githubIssueUrl: issue.htmlUrl,
        updatedAt: new Date(),
      },
      include: {
        project: {
          select: { id: true, name: true, slug: true },
        },
      },
    });

    this.logger.log(
      `Successfully created GitHub Issue #${issue.number} for incident ${incident.id}: ${issue.htmlUrl}`,
    );

    return updated;
  }

  /**
   * Transitions an incident's lifecycle status and dispatches a resolved alert when resolved.
   */
  async updateIncidentStatus(
    incidentId: string,
    status: IncidentStatus,
  ): Promise<Incident> {
    const existing = await this.prisma.incident.findUnique({
      where: { id: incidentId },
    });

    if (!existing) {
      throw new NotFoundException(`Incident with ID "${incidentId}" not found.`);
    }

    const isResolving = status === IncidentStatus.RESOLVED;
    const isReopening =
      status === IncidentStatus.OPEN || status === IncidentStatus.INVESTIGATING;

    const updated = await this.prisma.incident.update({
      where: { id: incidentId },
      data: {
        status,
        ...(isResolving
          ? { resolvedAt: existing.resolvedAt || new Date() }
          : isReopening
            ? { resolvedAt: null, resolvedAlertDispatchedAt: null }
            : {}),
        updatedAt: new Date(),
      },
      include: {
        project: {
          select: { id: true, name: true, slug: true },
        },
      },
    });

    if (isResolving && existing.status !== IncidentStatus.RESOLVED) {
      void this.notificationEngine
        .dispatchIncidentResolvedAlert(updated)
        .catch((err) =>
          this.logger.error(
            `Failed to dispatch resolved alert for incident ${incidentId}: ${err?.message || err}`,
          ),
        );
    }

    return updated;
  }

  /**
   * Queries ClickHouse for the most recent error trace belonging to a given service (and optional project).
   */
  private async findRecentErrorTraceForService(
    serviceName: string,
    projectId?: string,
  ): Promise<string | null> {
    const queryParams: Record<string, unknown> = { serviceName };
    const projectFilterSql = projectId
      ? buildClickHouseProjectScopeSql(
          { projectIds: [projectId], includeLegacyDefault: false },
          queryParams,
          'rcaErr',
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
      this.logger.error(
        `Failed to find error trace for service ${serviceName}: ${err?.message || err}`,
      );
      return null;
    }
  }
}
