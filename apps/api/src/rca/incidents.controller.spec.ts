import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { IncidentsController } from './incidents.controller';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';

describe('IncidentsController', () => {
  let controller: IncidentsController;
  let mockPrisma: any;
  let mockRcaService: any;

  const user1 = { id: 'user-1', email: 'alice@example.com' };

  beforeEach(() => {
    mockPrisma = {
      project: {
        findUnique: vi.fn(),
      },
      incident: {
        findMany: vi.fn(),
        findUnique: vi.fn(),
      },
    };

    mockRcaService = {
      diagnoseIncident: vi.fn(),
      createGithubIssue: vi.fn(),
      updateIncidentStatus: vi.fn(),
    };

    controller = new IncidentsController(mockPrisma, mockRcaService);
  });

  it('is protected by JwtAuthGuard', () => {
    const guards = Reflect.getMetadata(GUARDS_METADATA, IncidentsController);
    expect(guards).toContain(JwtAuthGuard);
  });

  it('listIncidents scopes to projects owned by the authenticated user when projectId is omitted', async () => {
    mockPrisma.incident.findMany.mockResolvedValue([{ id: 'inc-1' }]);

    const res = await controller.listIncidents(user1);

    expect(mockPrisma.incident.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { project: { ownerId: 'user-1' } },
      }),
    );
    expect(res).toHaveLength(1);
  });

  it('listIncidents filters by owned projectId and rejects unowned projectId', async () => {
    mockPrisma.project.findUnique.mockResolvedValueOnce({
      id: 'proj-1',
      ownerId: 'user-1',
    });
    mockPrisma.incident.findMany.mockResolvedValueOnce([{ id: 'inc-1', projectId: 'proj-1' }]);

    const res = await controller.listIncidents(user1, 'proj-1', 'OPEN', 'checkout', '10');
    expect(mockPrisma.incident.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          projectId: 'proj-1',
          status: 'OPEN',
          serviceName: 'checkout',
        },
        take: 10,
      }),
    );
    expect(res).toHaveLength(1);

    mockPrisma.project.findUnique.mockResolvedValueOnce({
      id: 'proj-2',
      ownerId: 'user-2',
    });
    await expect(controller.listIncidents(user1, 'proj-2')).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('getIncident enforces project ownership', async () => {
    mockPrisma.incident.findUnique.mockResolvedValueOnce({
      id: 'inc-1',
      project: { id: 'proj-1', name: 'Core', slug: 'core', ownerId: 'user-1' },
    });

    const inc = await controller.getIncident(user1, 'inc-1');
    expect(inc.id).toBe('inc-1');
    expect((inc.project as any).ownerId).toBeUndefined();

    mockPrisma.incident.findUnique.mockResolvedValueOnce({
      id: 'inc-2',
      project: { id: 'proj-2', name: 'Other', slug: 'other', ownerId: 'user-2' },
    });
    await expect(controller.getIncident(user1, 'inc-2')).rejects.toThrow(
      ForbiddenException,
    );

    mockPrisma.incident.findUnique.mockResolvedValueOnce(null);
    await expect(controller.getIncident(user1, 'missing')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('diagnoseIncident and createGithubIssue enforce ownership before delegating to RcaService', async () => {
    mockPrisma.incident.findUnique.mockResolvedValueOnce({
      id: 'inc-2',
      project: { id: 'proj-2', ownerId: 'user-2' },
    });
    await expect(controller.diagnoseIncident(user1, 'inc-2')).rejects.toThrow(
      ForbiddenException,
    );
    expect(mockRcaService.diagnoseIncident).not.toHaveBeenCalled();

    mockPrisma.incident.findUnique.mockResolvedValueOnce({
      id: 'inc-2',
      project: { id: 'proj-2', ownerId: 'user-2' },
    });
    await expect(controller.createGithubIssue(user1, 'inc-2')).rejects.toThrow(
      ForbiddenException,
    );
    expect(mockRcaService.createGithubIssue).not.toHaveBeenCalled();

    mockPrisma.incident.findUnique.mockResolvedValueOnce({
      id: 'inc-1',
      project: { id: 'proj-1', ownerId: 'user-1' },
    });
    mockRcaService.diagnoseIncident.mockResolvedValueOnce({ id: 'inc-1' });
    await controller.diagnoseIncident(user1, 'inc-1', 'trace-1');
    expect(mockRcaService.diagnoseIncident).toHaveBeenCalledWith('inc-1', 'trace-1');

    mockPrisma.incident.findUnique.mockResolvedValueOnce({
      id: 'inc-1',
      project: { id: 'proj-1', ownerId: 'user-1' },
    });
    mockRcaService.createGithubIssue.mockResolvedValueOnce({ id: 'inc-1' });
    await controller.createGithubIssue(user1, 'inc-1');
    expect(mockRcaService.createGithubIssue).toHaveBeenCalledWith('inc-1');

    mockPrisma.incident.findUnique.mockResolvedValueOnce({
      id: 'inc-2',
      project: { id: 'proj-2', ownerId: 'user-2' },
    });
    await expect(
      controller.updateIncidentStatus(user1, 'inc-2', { status: 'RESOLVED' }),
    ).rejects.toThrow(ForbiddenException);
    expect(mockRcaService.updateIncidentStatus).not.toHaveBeenCalled();

    mockPrisma.incident.findUnique.mockResolvedValueOnce({
      id: 'inc-1',
      project: { id: 'proj-1', ownerId: 'user-1' },
    });
    mockRcaService.updateIncidentStatus.mockResolvedValueOnce({
      id: 'inc-1',
      status: 'RESOLVED',
    });
    const updated = await controller.updateIncidentStatus(user1, 'inc-1', {
      status: 'RESOLVED',
    });
    expect(updated.status).toBe('RESOLVED');
    expect(mockRcaService.updateIncidentStatus).toHaveBeenCalledWith(
      'inc-1',
      'RESOLVED',
    );
  });
});
