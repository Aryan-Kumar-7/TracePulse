import { describe, it, expect, beforeEach, vi } from 'vitest';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TopologyController } from './topology.controller';

describe('TopologyController', () => {
  let controller: TopologyController;
  let mockTopologyService: any;

  beforeEach(() => {
    mockTopologyService = {
      getServiceMap: vi.fn().mockResolvedValue({
        windowMinutes: 15,
        nodes: [],
        edges: [],
      }),
    };

    controller = new TopologyController(mockTopologyService);
  });

  it('is protected by JwtAuthGuard', () => {
    const guards = Reflect.getMetadata(GUARDS_METADATA, TopologyController);
    expect(guards).toContain(JwtAuthGuard);
  });

  it('forwards authenticated userId and parsed query parameters to TopologyService', async () => {
    await controller.getTopology(
      { id: 'user-1' },
      '60',
      'proj-1',
      'false',
    );

    expect(mockTopologyService.getServiceMap).toHaveBeenCalledWith({
      userId: 'user-1',
      minutes: 60,
      projectId: 'proj-1',
      includeExternal: false,
    });
  });

  it('defaults minutes to 15 and includeExternal to true', async () => {
    await controller.getTopology({ id: 'user-1' });

    expect(mockTopologyService.getServiceMap).toHaveBeenCalledWith({
      userId: 'user-1',
      minutes: 15,
      projectId: undefined,
      includeExternal: true,
    });
  });
});
