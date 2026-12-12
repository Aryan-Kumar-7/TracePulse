import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { IncidentsController } from './incidents.controller';
import { TracesController } from './traces.controller';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';

describe('IncidentsController', () => {
  let controller: IncidentsController;
  let mockPrisma: any;
  let mockRcaService: any;
  let mockIncidentChatService: any;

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

    mockIncidentChatService = {
      getMessages: vi.fn(),
      sendMessage: vi.fn(),
      clearMessages: vi.fn(),
    };

    controller = new IncidentsController(
      mockPrisma,
      mockRcaService,
      mockIncidentChatService,
    );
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

  it('enforces ownership on GET, POST, and DELETE /incidents/:id/chat routes', async () => {
    // Reject unowned incident across all 3 chat routes
    for (const call of [
      () => controller.getIncidentChat(user1, 'inc-2'),
      () =>
        controller.sendIncidentChatMessage(user1, 'inc-2', {
          message: 'Which span failed?',
        }),
      () => controller.clearIncidentChat(user1, 'inc-2'),
    ]) {
      mockPrisma.incident.findUnique.mockResolvedValueOnce({
        id: 'inc-2',
        project: { id: 'proj-2', ownerId: 'user-2' },
      });
      await expect(call()).rejects.toThrow(ForbiddenException);
    }

    expect(mockIncidentChatService.getMessages).not.toHaveBeenCalled();
    expect(mockIncidentChatService.sendMessage).not.toHaveBeenCalled();
    expect(mockIncidentChatService.clearMessages).not.toHaveBeenCalled();

    // Reject missing incident
    mockPrisma.incident.findUnique.mockResolvedValueOnce(null);
    await expect(controller.getIncidentChat(user1, 'missing')).rejects.toThrow(
      NotFoundException,
    );

    // Allow owned incident
    mockPrisma.incident.findUnique.mockResolvedValueOnce({
      id: 'inc-1',
      project: { id: 'proj-1', ownerId: 'user-1' },
    });
    mockIncidentChatService.getMessages.mockResolvedValueOnce([{ id: 'm1' }]);
    const history = await controller.getIncidentChat(user1, 'inc-1');
    expect(history).toEqual({ incidentId: 'inc-1', messages: [{ id: 'm1' }] });

    mockPrisma.incident.findUnique.mockResolvedValueOnce({
      id: 'inc-1',
      project: { id: 'proj-1', ownerId: 'user-1' },
    });
    mockIncidentChatService.sendMessage.mockResolvedValueOnce({
      incidentId: 'inc-1',
      userMessage: { id: 'u1' },
      assistantMessage: { id: 'a1' },
    });
    const sent = await controller.sendIncidentChatMessage(user1, 'inc-1', {
      message: 'Which span failed?',
    });
    expect(sent.assistantMessage.id).toBe('a1');
    expect(mockIncidentChatService.sendMessage).toHaveBeenCalledWith(
      'inc-1',
      'user-1',
      'Which span failed?',
    );

    mockPrisma.incident.findUnique.mockResolvedValueOnce({
      id: 'inc-1',
      project: { id: 'proj-1', ownerId: 'user-1' },
    });
    mockIncidentChatService.clearMessages.mockResolvedValueOnce({ deletedCount: 3 });
    const cleared = await controller.clearIncidentChat(user1, 'inc-1');
    expect(cleared).toEqual({ incidentId: 'inc-1', cleared: true, deletedCount: 3 });
  });

  it('protects TracesController.diagnoseTrace with JwtAuthGuard', () => {
    const guards = Reflect.getMetadata(
      GUARDS_METADATA,
      TracesController.prototype.diagnoseTrace,
    );
    expect(guards).toContain(JwtAuthGuard);
  });
});
