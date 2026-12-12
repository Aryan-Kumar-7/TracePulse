import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { TopologyService } from './topology.service';

@Controller(['topology', 'v1/topology', 'v1/metrics/topology'])
@UseGuards(JwtAuthGuard)
export class TopologyController {
  constructor(private readonly topologyService: TopologyService) {}

  /**
   * Returns aggregated service dependency topology and health metrics over a moving window.
   */
  @Get()
  async getTopology(
    @CurrentUser() user: any,
    @Query('minutes') minutes?: string,
    @Query('projectId') projectId?: string,
    @Query('includeExternal') includeExternal?: string,
  ) {
    const parsedMinutes = minutes ? parseInt(minutes, 10) : 15;
    const includeExt =
      includeExternal === undefined
        ? true
        : includeExternal !== 'false' && includeExternal !== '0';

    return this.topologyService.getServiceMap({
      userId: user.id,
      minutes: Number.isFinite(parsedMinutes) ? parsedMinutes : 15,
      projectId: projectId?.trim() || undefined,
      includeExternal: includeExt,
    });
  }
}
