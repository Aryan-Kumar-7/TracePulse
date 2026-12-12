import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AnomalyController } from './anomaly.controller';

describe('AnomalyController', () => {
  let controller: AnomalyController;
  let mockAnomalyService: any;
  let mockPrisma: any;

  const user1 = { id: 'user-1', email: 'alice@example.com' };

  beforeEach(() => {
    mockAnomalyService = {
      runCheck: vi.fn().mockResolvedValue({
        evaluatedServices: 0,
        anomaliesBreached: 0,
        incidents: [],
      }),
      queryMovingWindowMetrics: vi.fn().mockResolvedValue([]),
    };

    mockPrisma = {
      project: {
        findFirst: vi.fn().mockResolvedValue({ id: 'proj-global-default' }),
        findUnique: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
      },
    };

    controller = new AnomalyController(mockAnomalyService, mockPrisma);
  });

  it('is protected by JwtAuthGuard', () => {
    const guards = Reflect.getMetadata(GUARDS_METADATA, AnomalyController);
    expect(guards).toContain(JwtAuthGuard);
  });

  it('rejects unowned or missing projectId on metrics and anomaly check', async () => {
    mockPrisma.project.findUnique.mockResolvedValueOnce(null);
    await expect(
      controller.getMovingWindowMetrics(user1, '15', 'missing-proj'),
    ).rejects.toThrow(NotFoundException);

    mockPrisma.project.findUnique.mockResolvedValueOnce({
      id: 'proj-2',
      slug: 'other',
      ownerId: 'user-2',
    });
    await expect(
      controller.triggerAnomalyCheck(user1, 'proj-2'),
    ).rejects.toThrow(ForbiddenException);

    expect(mockAnomalyService.queryMovingWindowMetrics).not.toHaveBeenCalled();
    expect(mockAnomalyService.runCheck).not.toHaveBeenCalled();
  });

  it('forwards validated project scope for metrics and anomaly checks', async () => {
    mockPrisma.project.findUnique.mockResolvedValue({
      id: 'proj-1',
      slug: 'app-1',
      ownerId: 'user-1',
    });

    await controller.getMovingWindowMetrics(user1, '15', 'proj-1');
    expect(mockAnomalyService.queryMovingWindowMetrics).toHaveBeenCalledWith(15, {
      projectIds: ['proj-1'],
      includeLegacyDefault: false,
    });

    await controller.triggerAnomalyCheck(user1, 'proj-1');
    expect(mockAnomalyService.runCheck).toHaveBeenCalledWith('proj-1');
  });
});
