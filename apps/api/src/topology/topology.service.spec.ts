import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import {
  buildServiceTopologyGraph,
  classifyNodeType,
  deriveEdgeStatus,
} from './topology.graph';
import { TopologyService, normalizeTopologyWindow } from './topology.service';

describe('Topology Graph & Service', () => {
  describe('normalizeTopologyWindow', () => {
    it('maps requested minutes to supported discrete windows', () => {
      expect(normalizeTopologyWindow(undefined)).toBe(15);
      expect(normalizeTopologyWindow(5)).toBe(5);
      expect(normalizeTopologyWindow(15)).toBe(15);
      expect(normalizeTopologyWindow(45)).toBe(60);
      expect(normalizeTopologyWindow(1440)).toBe(1440);
      expect(normalizeTopologyWindow(5000)).toBe(1440);
    });
  });

  describe('classifyNodeType & deriveEdgeStatus', () => {
    it('classifies databases, caches, queues, external hosts, and services accurately', () => {
      expect(classifyNodeType('postgresql', { dbSystem: 'postgresql' })).toBe('DATABASE');
      expect(classifyNodeType('redis', { dbSystem: 'redis' })).toBe('CACHE');
      expect(classifyNodeType('kafka', { messagingSystem: 'kafka' })).toBe('QUEUE');
      expect(classifyNodeType('api.stripe.com', { isExternalHost: true })).toBe('EXTERNAL');
      expect(classifyNodeType('payment-service')).toBe('SERVICE');
    });

    it('derives edge health thresholds properly', () => {
      expect(deriveEdgeStatus(0.2, 45)).toBe('HEALTHY');
      expect(deriveEdgeStatus(2.0, 200)).toBe('DEGRADED');
      expect(deriveEdgeStatus(0.5, 900)).toBe('DEGRADED');
      expect(deriveEdgeStatus(6.0, 120)).toBe('BREACH');
      expect(deriveEdgeStatus(0.5, 2500)).toBe('BREACH');
    });
  });

  describe('buildServiceTopologyGraph', () => {
    it('constructs nodes, service-to-service edges, virtual DB nodes, and blast-radius propagation', () => {
      const response = buildServiceTopologyGraph({
        windowMinutes: 15,
        projectId: 'proj-1',
        includeExternal: true,
        serviceRows: [
          {
            service_name: 'api-gateway',
            total_spans: '150',
            error_spans: '0',
            error_rate: '0',
            p50_latency_ms: '35',
            p95_latency_ms: '95',
            p99_latency_ms: '140',
            sample_trace_id: 'trace-gw-1',
          },
          {
            service_name: 'order-service',
            total_spans: '150',
            error_spans: '0',
            error_rate: '0',
            p50_latency_ms: '45',
            p95_latency_ms: '110',
            p99_latency_ms: '180',
            sample_trace_id: 'trace-ord-1',
          },
          {
            service_name: 'payment-service',
            total_spans: '150',
            error_spans: '30',
            error_rate: '20',
            p50_latency_ms: '320',
            p95_latency_ms: '2100',
            p99_latency_ms: '2800',
            sample_error_trace_id: 'trace-pay-err',
            sample_trace_id: 'trace-pay-1',
          },
        ],
        edgeRows: [
          {
            source: 'api-gateway',
            target: 'order-service',
            call_count: '150',
            error_count: '0',
            avg_duration_ms: '40',
            p95_duration_ms: '105',
          },
          {
            source: 'order-service',
            target: 'payment-service',
            call_count: '150',
            error_count: '30',
            avg_duration_ms: '410',
            p95_duration_ms: '2200',
          },
        ],
        virtualRows: [
          {
            source: 'payment-service',
            db_system: 'postgresql',
            db_name: 'tracepulse',
            call_count: '150',
            error_count: '15',
            avg_duration_ms: '180',
            p50_duration_ms: '90',
            p95_duration_ms: '1500',
            p99_duration_ms: '2300',
            sample_error_trace_id: 'trace-db-err',
          },
          {
            source: 'order-service',
            db_system: 'redis',
            call_count: '75',
            error_count: '0',
            avg_duration_ms: '3.2',
            p50_duration_ms: '2.1',
            p95_duration_ms: '6.5',
            p99_duration_ms: '9.0',
          },
        ],
        alertRules: [],
        openIncidentCounts: {
          'payment-service': 1,
        },
      });

      expect(response.nodes).toHaveLength(5);
      expect(response.edges).toHaveLength(4);

      const paymentNode = response.nodes.find((n) => n.id === 'payment-service')!;
      expect(paymentNode.healthStatus).toBe('BREACH');
      expect(paymentNode.activeIncidentCount).toBe(1);
      expect(paymentNode.sampleTraceId).toBe('trace-pay-err');

      // Upstream caller of BREACH payment-service is automatically elevated to DEGRADED
      const orderNode = response.nodes.find((n) => n.id === 'order-service')!;
      expect(orderNode.healthStatus).toBe('DEGRADED');
      expect(orderNode.breachReasons.some((r) => r.includes('payment-service'))).toBe(true);

      const gatewayNode = response.nodes.find((n) => n.id === 'api-gateway')!;
      expect(gatewayNode.healthStatus).toBe('HEALTHY');

      const dbNode = response.nodes.find((n) => n.id === 'db:postgresql:tracepulse')!;
      expect(dbNode.type).toBe('DATABASE');
      expect(dbNode.isVirtual).toBe(true);
      expect(dbNode.healthStatus).toBe('BREACH');

      const cacheNode = response.nodes.find((n) => n.id === 'cache:redis')!;
      expect(cacheNode.type).toBe('CACHE');
      expect(cacheNode.rpm).toBe(5);
      expect(cacheNode.healthStatus).toBe('HEALTHY');

      // Summary excludes virtual nodes from totalRpm to avoid double-counting spans
      expect(response.summary.totalNodes).toBe(5);
      expect(response.summary.totalEdges).toBe(4);
      expect(response.summary.totalRpm).toBe(30); // (150+150+150)/15
      expect(response.summary.breachCount).toBe(2);
      expect(response.summary.degradedCount).toBe(1);
      expect(response.summary.healthyCount).toBe(2);
    });

    it('respects custom alertRules and omits virtual dependencies when includeExternal is false', () => {
      const response = buildServiceTopologyGraph({
        windowMinutes: 5,
        projectId: 'proj-1',
        includeExternal: false,
        serviceRows: [
          {
            service_name: 'checkout-api',
            total_spans: '50',
            error_spans: '2',
            error_rate: '4',
            p50_latency_ms: '50',
            p95_latency_ms: '300',
            p99_latency_ms: '450',
          },
        ],
        edgeRows: [],
        virtualRows: [
          {
            source: 'checkout-api',
            db_system: 'postgresql',
            call_count: '50',
            error_count: '0',
            avg_duration_ms: '10',
            p95_duration_ms: '20',
          },
        ],
        alertRules: [
          {
            serviceName: 'checkout-api',
            metric: 'ERROR_RATE',
            threshold: 2.5,
          },
        ],
        openIncidentCounts: {},
      });

      expect(response.nodes).toHaveLength(1);
      expect(response.edges).toHaveLength(0);
      expect(response.nodes[0].healthStatus).toBe('BREACH');
    });

    it('deduplicates virtual nodes when a real service node already handles that edge', () => {
      const response = buildServiceTopologyGraph({
        windowMinutes: 15,
        projectId: null,
        includeExternal: true,
        serviceRows: [
          {
            service_name: 'payment-service',
            total_spans: '30',
            error_spans: '0',
            error_rate: '0',
            p50_latency_ms: '10',
            p95_latency_ms: '20',
            p99_latency_ms: '30',
          },
          {
            service_name: 'postgres',
            total_spans: '30',
            error_spans: '0',
            error_rate: '0',
            p50_latency_ms: '5',
            p95_latency_ms: '10',
            p99_latency_ms: '15',
          },
        ],
        edgeRows: [
          {
            source: 'payment-service',
            target: 'postgres',
            call_count: '30',
            error_count: '0',
            avg_duration_ms: '5',
            p95_duration_ms: '10',
          },
        ],
        virtualRows: [
          {
            source: 'payment-service',
            peer_service: 'postgres',
            call_count: '30',
            error_count: '0',
            avg_duration_ms: '5',
            p95_duration_ms: '10',
          },
        ],
        alertRules: [],
        openIncidentCounts: {},
      });

      expect(response.nodes).toHaveLength(2);
      expect(response.edges).toHaveLength(1);
    });

    it('handles empty ClickHouse results cleanly', () => {
      const response = buildServiceTopologyGraph({
        windowMinutes: 15,
        projectId: 'proj-empty',
        includeExternal: true,
        serviceRows: [],
        edgeRows: [],
        virtualRows: [],
        alertRules: [],
        openIncidentCounts: {},
      });

      expect(response.nodes).toEqual([]);
      expect(response.edges).toEqual([]);
      expect(response.summary).toEqual({
        totalNodes: 0,
        totalEdges: 0,
        healthyCount: 0,
        degradedCount: 0,
        breachCount: 0,
        totalRpm: 0,
        globalErrorRate: 0,
      });
    });
  });

  describe('TopologyService', () => {
    let service: TopologyService;
    let mockClickHouseQuery: ReturnType<typeof vi.fn>;
    let mockPrisma: any;

    beforeEach(() => {
      mockClickHouseQuery = vi.fn().mockResolvedValue({
        json: vi.fn().mockResolvedValue([]),
      });

      const mockClickHouseService: any = {
        getClient: () => ({
          query: mockClickHouseQuery,
        }),
      };

      mockPrisma = {
        project: {
          findUnique: vi.fn(),
          findFirst: vi.fn(),
          findMany: vi.fn(),
        },
        alertRule: {
          findMany: vi.fn().mockResolvedValue([]),
        },
        incident: {
          groupBy: vi.fn().mockResolvedValue([]),
        },
      };

      service = new TopologyService(mockClickHouseService, mockPrisma);
    });

    it('throws NotFoundException or ForbiddenException for unauthorized projectId', async () => {
      mockPrisma.project.findUnique.mockResolvedValueOnce(null);
      await expect(
        service.getServiceMap({ userId: 'user-1', projectId: 'missing-proj' }),
      ).rejects.toThrow(NotFoundException);

      mockPrisma.project.findUnique.mockResolvedValueOnce({
        id: 'proj-2',
        slug: 'other',
        ownerId: 'user-2',
      });
      await expect(
        service.getServiceMap({ userId: 'user-1', projectId: 'proj-2' }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('queries ClickHouse and PostgreSQL for an owned project and returns assembled topology', async () => {
      mockPrisma.project.findUnique.mockResolvedValueOnce({
        id: 'proj-1',
        slug: 'default',
        ownerId: 'user-1',
      });
      mockPrisma.project.findFirst.mockResolvedValueOnce({ id: 'proj-1' });
      mockPrisma.incident.groupBy.mockResolvedValueOnce([
        { serviceName: 'api-gateway', _count: { _all: 1 } },
      ]);

      mockClickHouseQuery
        .mockResolvedValueOnce({
          json: async () => [
            {
              service_name: 'api-gateway',
              total_spans: '60',
              error_spans: '0',
              error_rate: '0',
              p50_latency_ms: '12',
              p95_latency_ms: '25',
              p99_latency_ms: '40',
            },
          ],
        })
        .mockResolvedValueOnce({ json: async () => [] })
        .mockResolvedValueOnce({ json: async () => [] });

      const result = await service.getServiceMap({
        userId: 'user-1',
        projectId: 'proj-1',
        minutes: 15,
        includeExternal: true,
      });

      expect(mockClickHouseQuery).toHaveBeenCalledTimes(3);
      expect(result.projectId).toBe('proj-1');
      expect(result.nodes).toHaveLength(1);
      expect(result.nodes[0].activeIncidentCount).toBe(1);
      expect(result.nodes[0].healthStatus).toBe('BREACH');
    });

    it('maintains strict multi-tenant isolation when primary user project has no spans and returns empty when user has no projects', async () => {
      mockPrisma.project.findUnique.mockResolvedValueOnce({
        id: 'user-proj-1',
        slug: 'user-proj',
        ownerId: 'user-1',
      });
      // Global default project belongs to another tenant (`core-default`)
      mockPrisma.project.findFirst.mockResolvedValueOnce({ id: 'core-default' });

      mockClickHouseQuery
        .mockResolvedValueOnce({ json: async () => [] })
        .mockResolvedValueOnce({ json: async () => [] })
        .mockResolvedValueOnce({ json: async () => [] });

      const result = await service.getServiceMap({
        userId: 'user-1',
        projectId: 'user-proj-1',
        minutes: 15,
      });

      // Must NOT fall back to core-default's ClickHouse spans or Prisma alertRules/incidents
      expect(mockClickHouseQuery).toHaveBeenCalledTimes(3);
      expect(mockPrisma.alertRule.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ projectId: { in: ['user-proj-1'] } }),
        }),
      );
      expect(result.nodes).toEqual([]);

      // When user owns zero projects, must NOT issue an unfiltered ClickHouse query
      mockClickHouseQuery.mockClear();
      mockPrisma.project.findFirst.mockResolvedValueOnce({ id: 'core-default' });
      mockPrisma.project.findMany.mockResolvedValueOnce([]);

      const emptyResult = await service.getServiceMap({ userId: 'user-no-projects' });
      expect(mockClickHouseQuery).not.toHaveBeenCalled();
      expect(emptyResult.nodes).toEqual([]);
    });
  });
});
