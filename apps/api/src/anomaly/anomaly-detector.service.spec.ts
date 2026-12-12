import { describe, it, expect, beforeEach, vi } from 'vitest';
import { AnomalyDetectorService } from './anomaly-detector.service';

describe('AnomalyDetectorService', () => {
  let service: AnomalyDetectorService;
  let mockClickHouse: any;
  let mockPrisma: any;
  let mockRcaService: any;
  let mockNotificationEngine: any;

  beforeEach(() => {
    mockClickHouse = {
      getClient: () => ({
        query: vi.fn(),
      }),
    };

    mockPrisma = {
      project: {
        findFirst: vi.fn().mockResolvedValue({
          id: 'proj-1',
          name: 'Core',
          slug: 'core',
          ownerId: 'user-1',
        }),
        findMany: vi.fn().mockResolvedValue([{ id: 'proj-1' }, { id: 'proj-2' }]),
      },
      alertRule: {
        findMany: vi.fn().mockResolvedValue([]),
      },
      incident: {
        findFirst: vi.fn().mockResolvedValue(null),
        findMany: vi.fn().mockResolvedValue([]),
        create: vi.fn(),
        update: vi.fn(),
      },
    };

    mockRcaService = {
      diagnoseIncident: vi.fn().mockResolvedValue({}),
    };

    mockNotificationEngine = {
      dispatchIncidentOpenedAlert: vi
        .fn()
        .mockResolvedValue({ dispatched: true, channelResults: [] }),
      dispatchIncidentResolvedAlert: vi
        .fn()
        .mockResolvedValue({ dispatched: true, channelResults: [] }),
    };

    service = new AnomalyDetectorService(
      mockClickHouse,
      mockPrisma,
      mockRcaService,
      mockNotificationEngine,
    );
  });

  it('triggers fallback open alert if automated RCA diagnosis rejects', async () => {
    const createdIncident = {
      id: 'inc-fallback',
      projectId: 'proj-1',
      serviceName: 'billing-api',
      traceId: 'trace-1',
      errorRate: 40,
      p99LatencyMs: 500,
      summary: 'Error rate breach',
      status: 'OPEN',
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    vi.spyOn(service, 'queryMovingWindowMetrics').mockResolvedValue([
      {
        serviceName: 'billing-api',
        totalSpans: 25,
        errorSpans: 10,
        errorRate: 40,
        p50LatencyMs: 50,
        p95LatencyMs: 200,
        p99LatencyMs: 500,
        sampleTraceId: 'trace-1',
      },
    ]);
    mockPrisma.incident.create.mockResolvedValue(createdIncident);
    mockRcaService.diagnoseIncident.mockRejectedValueOnce(
      new Error('ClickHouse timeout'),
    );

    await service.runCheck();
    await new Promise((r) => setTimeout(r, 10));

    expect(
      mockNotificationEngine.dispatchIncidentOpenedAlert,
    ).toHaveBeenCalledWith(createdIncident);
  });

  it('auto-resolves open incidents and dispatches resolved alert when service metrics recover', async () => {
    vi.spyOn(service, 'queryMovingWindowMetrics').mockResolvedValue([
      {
        serviceName: 'billing-api',
        totalSpans: 50,
        errorSpans: 0,
        errorRate: 0,
        p50LatencyMs: 20,
        p95LatencyMs: 80,
        p99LatencyMs: 120,
      },
    ]);

    mockPrisma.incident.findMany.mockResolvedValue([
      {
        id: 'inc-open',
        projectId: 'proj-1',
        serviceName: 'billing-api',
        status: 'INVESTIGATING',
      },
    ]);
    mockPrisma.incident.update.mockResolvedValue({
      id: 'inc-open',
      projectId: 'proj-1',
      serviceName: 'billing-api',
      status: 'RESOLVED',
      resolvedAt: new Date(),
    });

    await service.runCheck();

    expect(mockPrisma.incident.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'inc-open' },
        data: expect.objectContaining({ status: 'RESOLVED' }),
      }),
    );
    expect(
      mockNotificationEngine.dispatchIncidentResolvedAlert,
    ).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'inc-open', status: 'RESOLVED' }),
    );
  });

  it('routes anomalies from multiple projects to their own respective projectIds', async () => {
    vi.spyOn(service, 'queryMovingWindowMetrics').mockResolvedValue([
      {
        projectId: 'proj-2',
        serviceName: 'checkout-api',
        totalSpans: 20,
        errorSpans: 10,
        errorRate: 50,
        p50LatencyMs: 100,
        p95LatencyMs: 600,
        p99LatencyMs: 2500,
        sampleTraceId: 'trace-proj-2',
      },
      {
        serviceName: 'legacy-worker',
        totalSpans: 20,
        errorSpans: 8,
        errorRate: 40,
        p50LatencyMs: 80,
        p95LatencyMs: 300,
        p99LatencyMs: 700,
        sampleTraceId: 'trace-legacy',
      },
    ]);

    mockPrisma.incident.create.mockImplementation(async ({ data }: any) => ({
      id: `inc-${data.projectId}-${data.serviceName}`,
      ...data,
      createdAt: new Date(),
      updatedAt: new Date(),
    }));

    const result = await service.runCheck();

    expect(result.anomaliesBreached).toBe(2);
    expect(mockPrisma.incident.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          projectId: 'proj-2',
          serviceName: 'checkout-api',
          traceId: 'trace-proj-2',
        }),
      }),
    );
    expect(mockPrisma.incident.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          projectId: 'proj-1',
          serviceName: 'legacy-worker',
          traceId: 'trace-legacy',
        }),
      }),
    );
  });
});
