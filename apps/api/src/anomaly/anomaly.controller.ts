import { Controller, Get, Optional, Post, Query, UseGuards } from '@nestjs/common';
import { AnomalyDetectorService } from './anomaly-detector.service';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectAuthorizationService } from '../common/project-authorization.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { CurrentUser } from '../auth/current-user.decorator';

@Controller(['v1', 'anomalies', 'v1/anomalies'])
@UseGuards(JwtAuthGuard, RolesGuard)
export class AnomalyController {
  private readonly projectAuth: ProjectAuthorizationService;

  constructor(
    private readonly anomalyService: AnomalyDetectorService,
    private readonly prisma: PrismaService,
    @Optional() projectAuth?: ProjectAuthorizationService,
  ) {
    this.projectAuth = projectAuth ?? new ProjectAuthorizationService(this.prisma);
  }

  /**
   * Triggers an immediate moving-window anomaly check against ClickHouse for an owned project.
   */
  @Post(['anomaly/check', 'check'])
  @Roles('ADMIN', 'MEMBER')
  async triggerAnomalyCheck(
    @CurrentUser() user: any,
    @Query('projectId') projectId?: string,
  ) {
    const scope = await this.projectAuth.resolveUserProjectScope(user.id, projectId);
    const targetProjectId = projectId?.trim() || scope.projectIds[0];
    if (!targetProjectId) {
      return { evaluatedServices: 0, anomaliesBreached: 0, incidents: [] };
    }
    return this.anomalyService.runCheck(targetProjectId);
  }

  /**
   * Returns moving-window service metrics from ClickHouse scoped to the user's owned project(s).
   * Matches both GET /v1/metrics/moving-window and GET /anomalies/metrics.
   */
  @Get(['metrics/moving-window', 'metrics'])
  async getMovingWindowMetrics(
    @CurrentUser() user: any,
    @Query('minutes') minutes?: string,
    @Query('projectId') projectId?: string,
  ) {
    const scope = await this.projectAuth.resolveUserProjectScope(user.id, projectId);
    const windowMinutes = minutes ? parseInt(minutes, 10) : 5;
    return this.anomalyService.queryMovingWindowMetrics(windowMinutes, scope);
  }
}
