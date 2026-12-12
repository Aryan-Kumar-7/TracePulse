import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TracesController } from './traces.controller';

describe('TracesController', () => {
  let controller: TracesController;
  let mockSpanTreeService: any;
  let mockRcaService: any;
  let mockPrisma: any;

  const user1 = { id: 'user-1', email: 'alice@example.com' };

  beforeEach(() => {
    mockSpanTreeService = {
      getRecentTraces: vi.fn().mockResolvedValue([]),
      searchTraces: vi.fn().mockResolvedValue({
        traces: [],
        availableServices: [],
        limit: 25,
        offset: 0,
        hasMore: false,
        nextOffset: null,
      }),
      getTraceSpans: vi.fn().mockResolvedValue([]),
      buildSpanTree: vi.fn().mockReturnValue({
        traceId: '',
        rootNodes: [],
        totalSpans: 0,
        services: [],
        durationMs: 0,
        hasErrors: false,
      }),
      extractCriticalFailurePath: vi.fn().mockReturnValue({
        hasFailure: false,
        rootFailingSpan: null,
        path: [],
        failureType: 'NONE',
        durationMs: 0,
        impactedServices: [],
      }),
      formatSpanTreeAscii: vi.fn().mockReturnValue(''),
    };

    mockRcaService = {
      diagnoseTrace: vi.fn().mockResolvedValue({ traceId: 't1' }),
    };

    mockPrisma = {
      project: {
        findFirst: vi.fn().mockResolvedValue({ id: 'proj-global-default' }),
        findUnique: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
      },
    };

    controller = new TracesController(
      mockSpanTreeService,
      mockRcaService,
      mockPrisma,
    );
  });

  it('protects the entire controller with JwtAuthGuard', () => {
    const guards = Reflect.getMetadata(GUARDS_METADATA, TracesController);
    expect(guards).toContain(JwtAuthGuard);
  });

  it('rejects unowned or missing projectId across trace endpoints', async () => {
    mockPrisma.project.findUnique.mockResolvedValueOnce(null);
    await expect(
      controller.searchTraces(user1, 'missing-proj'),
    ).rejects.toThrow(NotFoundException);

    mockPrisma.project.findUnique.mockResolvedValueOnce({
      id: 'proj-other',
      slug: 'other',
      ownerId: 'user-2',
    });
    await expect(
      controller.searchTraces(user1, 'proj-other'),
    ).rejects.toThrow(ForbiddenException);

    mockPrisma.project.findUnique.mockResolvedValueOnce({
      id: 'proj-other',
      slug: 'other',
      ownerId: 'user-2',
    });
    await expect(
      controller.getTraceTree(user1, 'trace-1', 'proj-other'),
    ).rejects.toThrow(ForbiddenException);

    expect(mockSpanTreeService.searchTraces).not.toHaveBeenCalled();
    expect(mockSpanTreeService.getTraceSpans).not.toHaveBeenCalled();
  });

  it('enforces strict isolation for newly created projects and enables legacy default only on default project', async () => {
    // Non-default user project
    mockPrisma.project.findUnique.mockResolvedValueOnce({
      id: 'proj-new-user',
      slug: 'my-service-xyz',
      ownerId: 'user-1',
    });

    await controller.searchTraces(
      user1,
      'proj-new-user',
      'status:ERROR',
      undefined,
      'payment-service',
      '500',
      undefined,
      '60',
      '20',
      '0',
    );

    expect(mockSpanTreeService.searchTraces).toHaveBeenCalledWith(
      { projectIds: ['proj-new-user'], includeLegacyDefault: false },
      expect.objectContaining({
        q: 'status:ERROR',
        service: 'payment-service',
        minDurationMs: 500,
        minutes: 60,
        limit: 20,
        offset: 0,
      }),
    );

    // Default project
    mockPrisma.project.findUnique.mockResolvedValueOnce({
      id: 'proj-global-default',
      slug: 'default',
      ownerId: 'user-1',
    });

    await controller.getRecentTraces(user1, '15', 'proj-global-default');
    expect(mockSpanTreeService.getRecentTraces).toHaveBeenCalledWith(15, {
      projectIds: ['proj-global-default'],
      includeLegacyDefault: true,
    });
  });

  it('passes resolved project scope to getTraceTree and diagnoseTrace', async () => {
    mockPrisma.project.findUnique.mockResolvedValue({
      id: 'proj-1',
      slug: 'app-1',
      ownerId: 'user-1',
    });

    await controller.getTraceTree(user1, 'trace-123', 'proj-1');
    expect(mockSpanTreeService.getTraceSpans).toHaveBeenCalledWith('trace-123', {
      projectIds: ['proj-1'],
      includeLegacyDefault: false,
    });

    await controller.diagnoseTrace(user1, 'trace-123', 'payment-service', 'proj-1');
    expect(mockRcaService.diagnoseTrace).toHaveBeenCalledWith(
      'trace-123',
      'payment-service',
      { projectIds: ['proj-1'], includeLegacyDefault: false },
    );
  });
});
