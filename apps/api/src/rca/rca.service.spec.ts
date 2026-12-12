import { describe, it, expect, vi, beforeEach } from 'vitest';
import { RcaService } from './rca.service';
import { NotFoundException } from '@nestjs/common';
import { SpanTreeService } from './span-tree.service';
import { AiDiagnosisService } from './ai-diagnosis.service';

describe('RcaService', () => {
  let rcaService: RcaService;
  let mockPrisma: any;
  let mockClickHouse: any;
  let spanTreeService: SpanTreeService;
  let aiDiagnosisService: AiDiagnosisService;
  let mockNotificationEngine: any;

  const mockIncident = {
    id: 'inc-123',
    projectId: 'proj-1',
    serviceName: 'order-service',
    traceId: '11111111-2222-3333-4444-555555555555',
    errorRate: 25.5,
    p99LatencyMs: 2500,
    summary: 'Error spike detected',
    rootCauseMarkdown: null,
    status: 'OPEN',
    createdAt: new Date(),
    updatedAt: new Date(),
    project: { id: 'proj-1', name: 'TracePulse Core', slug: 'default' },
  };

  beforeEach(() => {
    mockPrisma = {
      incident: {
        findUnique: vi.fn(),
        update: vi.fn(),
      },
      deployment: {
        findMany: vi.fn().mockResolvedValue([]),
      },
    };

    mockClickHouse = {
      getClient: () => ({
        query: vi.fn().mockResolvedValue({
          json: async () => [],
        }),
      }),
    };

    spanTreeService = new SpanTreeService(mockClickHouse);
    aiDiagnosisService = new AiDiagnosisService({ get: () => undefined } as any);
    const mockGithubService: any = {
      isConfigured: vi.fn().mockReturnValue(true),
      findSuspectCommit: vi.fn().mockResolvedValue({
        sha: 'abcd1234efgh5678',
        shortSha: 'abcd123',
        message: 'fix: checkout retry',
        authorName: 'Aryan Kumar',
        url: 'https://github.com/Aryan-Kumar-7/TracePulse/commit/abcd1234efgh5678',
        pushedAt: new Date().toISOString(),
      }),
      createIssue: vi.fn().mockResolvedValue({
        number: 88,
        url: 'https://api.github.com/repos/Aryan-Kumar-7/TracePulse/issues/88',
        htmlUrl: 'https://github.com/Aryan-Kumar-7/TracePulse/issues/88',
        title: '[TracePulse Incident] order-service: Error spike detected',
        state: 'open',
        createdAt: new Date().toISOString(),
      }),
    };

    const mockGithubAppService: any = {
      isAppConfigured: vi.fn().mockReturnValue(false),
      getInstallationAccessToken: vi.fn().mockResolvedValue('ghs_test_token'),
    };

    mockNotificationEngine = {
      deriveIncidentSeverity: vi.fn().mockReturnValue('P1'),
      dispatchIncidentOpenedAlert: vi
        .fn()
        .mockResolvedValue({ dispatched: true, channelResults: [] }),
      dispatchIncidentResolvedAlert: vi
        .fn()
        .mockResolvedValue({ dispatched: true, channelResults: [] }),
    };

    rcaService = new RcaService(
      mockPrisma,
      mockClickHouse,
      spanTreeService,
      aiDiagnosisService,
      mockGithubService,
      mockGithubAppService,
      mockNotificationEngine,
    );
  });

  it('throws NotFoundException when diagnosing non-existent incident', async () => {
    mockPrisma.incident.findUnique.mockResolvedValue(null);

    await expect(rcaService.diagnoseIncident('non-existent-id')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('diagnoses incident and persists markdown post-mortem to PostgreSQL', async () => {
    mockPrisma.incident.findUnique.mockResolvedValue(mockIncident);
    mockPrisma.incident.update.mockImplementation((args: any) => ({
      ...mockIncident,
      ...args.data,
    }));

    vi.spyOn(spanTreeService, 'getTraceSpans').mockResolvedValue([
      {
        trace_id: mockIncident.traceId,
        span_id: 's1',
        parent_span_id: '',
        service_name: 'order-service',
        name: 'POST /checkout',
        kind: 'SERVER',
        start_time: '2026-10-19 12:00:00.000000',
        end_time: '2026-10-19 12:00:02.500000',
        duration_ms: 2500,
        status_code: 'ERROR',
        status_message: 'QueryTimeoutException: Lock wait timeout exceeded',
        attributes: {
          'db.system': 'postgresql',
          'exception.type': 'QueryTimeoutException',
        },
      },
    ]);

    const updated = await rcaService.diagnoseIncident('inc-123');

    expect(mockPrisma.incident.update).toHaveBeenCalledTimes(1);
    const updateCall = mockPrisma.incident.update.mock.calls[0][0];

    expect(updateCall.where.id).toBe('inc-123');
    expect(updateCall.data.rootCauseMarkdown).toContain('## Executive Summary & Severity');
    expect(updateCall.data.rootCauseMarkdown).toContain('## Root Cause Analysis');
    expect(updateCall.data.rootCauseMarkdown).toContain('## Remediation & Action Items');
    expect(updateCall.data.status).toBe('INVESTIGATING');
    expect(updateCall.data.suspectCommitSha).toBe('abcd1234efgh5678');
    expect(updateCall.data.suspectCommitAuthor).toBe('Aryan Kumar');
    expect(updated.rootCauseMarkdown).toBeTruthy();
    expect(mockNotificationEngine.dispatchIncidentOpenedAlert).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'inc-123' }),
      'P1',
    );
  });

  it('handles incidents without traceId by synthesizing metric fallback', async () => {
    const noTraceIncident = { ...mockIncident, traceId: null };
    mockPrisma.incident.findUnique.mockResolvedValue(noTraceIncident);
    mockPrisma.incident.update.mockImplementation((args: any) => ({
      ...noTraceIncident,
      ...args.data,
    }));

    // ClickHouse returns no error traces either
    const updated = await rcaService.diagnoseIncident('inc-123');

    expect(mockPrisma.incident.update).toHaveBeenCalledTimes(1);
    const updateCall = mockPrisma.incident.update.mock.calls[0][0];
    expect(updateCall.data.rootCauseMarkdown).toContain('Incident Diagnostic Report');
    expect(updateCall.data.rootCauseMarkdown).toContain('order-service');
    expect(mockNotificationEngine.dispatchIncidentOpenedAlert).toHaveBeenCalledTimes(1);
  });

  it('creates GitHub issue and persists issue URL on incident', async () => {
    mockPrisma.incident.findUnique.mockResolvedValue(mockIncident);
    mockPrisma.incident.update.mockImplementation((args: any) => ({
      ...mockIncident,
      ...args.data,
    }));

    const result = await rcaService.createGithubIssue('inc-123');

    expect(mockPrisma.incident.update).toHaveBeenCalledTimes(1);
    const updateCall = mockPrisma.incident.update.mock.calls[0][0];
    expect(updateCall.data.githubIssueNumber).toBe(88);
    expect(updateCall.data.githubIssueUrl).toContain('issues/88');
    expect(result.githubIssueNumber).toBe(88);
  });

  it('returns existing incident idempotently when GitHub issue already exists', async () => {
    const existingIssueIncident = {
      ...mockIncident,
      githubIssueNumber: 88,
      githubIssueUrl: 'https://github.com/Aryan-Kumar-7/TracePulse/issues/88',
    };
    mockPrisma.incident.findUnique.mockResolvedValue(existingIssueIncident);

    const result = await rcaService.createGithubIssue('inc-123');

    // Should not call update again
    expect(mockPrisma.incident.update).not.toHaveBeenCalled();
    expect(result.githubIssueNumber).toBe(88);
  });

  it('passes project githubDefaultBranch to findSuspectCommit during diagnosis', async () => {
    const branchIncident = {
      ...mockIncident,
      traceId: null,
      project: {
        id: 'proj-1',
        name: 'TracePulse Core',
        slug: 'default',
        githubInstallationId: null,
        githubRepoOwner: 'AcmeCorp',
        githubRepoName: 'backend-api',
        githubDefaultBranch: 'develop',
      },
    };
    mockPrisma.incident.findUnique.mockResolvedValue(branchIncident);
    mockPrisma.incident.update.mockImplementation((args: any) => ({
      ...branchIncident,
      ...args.data,
    }));

    await rcaService.diagnoseIncident('inc-123');

    const mockGithubService = (rcaService as any).githubService;
    expect(mockGithubService.findSuspectCommit).toHaveBeenCalledWith(
      branchIncident.createdAt,
      60,
      expect.objectContaining({
        owner: 'AcmeCorp',
        repo: 'backend-api',
        branch: 'develop',
      }),
    );
  });

  it('updateIncidentStatus resolves incident and dispatches resolved alert once', async () => {
    mockPrisma.incident.findUnique.mockResolvedValue({
      ...mockIncident,
      status: 'INVESTIGATING',
      resolvedAt: null,
    });
    mockPrisma.incident.update.mockImplementation((args: any) => ({
      ...mockIncident,
      ...args.data,
    }));

    const resolved = await rcaService.updateIncidentStatus('inc-123', 'RESOLVED');

    expect(resolved.status).toBe('RESOLVED');
    expect(mockNotificationEngine.dispatchIncidentResolvedAlert).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'inc-123', status: 'RESOLVED' }),
    );
  });

  it('correlates suspect cloud deployment within 60m prior to incident and persists lag minutes', async () => {
    const incidentTime = new Date('2026-12-12T12:15:00.000Z');
    const previewDeployTime = new Date('2026-12-12T12:12:00.000Z');
    const prodDeployTime = new Date('2026-12-12T12:11:00.000Z');

    const incWithTime = {
      ...mockIncident,
      traceId: null,
      createdAt: incidentTime,
    };

    mockPrisma.incident.findUnique.mockResolvedValue(incWithTime);
    mockPrisma.incident.update.mockImplementation((args: any) => ({
      ...incWithTime,
      ...args.data,
    }));

    mockPrisma.deployment.findMany.mockResolvedValue([
      {
        id: 'dep-preview-web',
        projectId: 'proj-1',
        provider: 'VERCEL',
        externalDeployId: 'dpl_preview',
        serviceName: 'web-frontend',
        environment: 'preview',
        status: 'READY',
        commitSha: '1111111',
        commitMessage: 'preview tweak',
        commitAuthor: 'bob',
        branch: 'feat/ui',
        deployUrl: 'https://preview.vercel.app',
        deployedAt: previewDeployTime,
      },
      {
        id: 'dep-prod-order',
        projectId: 'proj-1',
        provider: 'RENDER',
        externalDeployId: 'dep-render-42',
        serviceName: 'order-service',
        environment: 'production',
        status: 'READY',
        commitSha: '2222222',
        commitMessage: 'feat: update order lock timeout',
        commitAuthor: 'aryan',
        branch: 'main',
        deployUrl: 'https://order-service.onrender.com',
        deployedAt: prodDeployTime,
      },
    ]);

    await rcaService.diagnoseIncident('inc-123');

    expect(mockPrisma.deployment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          projectId: 'proj-1',
          deployedAt: {
            gte: new Date('2026-12-12T11:15:00.000Z'),
            lte: incidentTime,
          },
        }),
      }),
    );

    const updateCall = mockPrisma.incident.update.mock.calls[0][0];
    expect(updateCall.data.suspectDeploymentId).toBe('dep-prod-order');
    expect(updateCall.data.deployLagMinutes).toBe(4);
    expect(updateCall.data.rootCauseMarkdown).toContain('dep-render-42');
    expect(updateCall.data.rootCauseMarkdown).toContain('4m after RENDER production deploy');
  });
});
