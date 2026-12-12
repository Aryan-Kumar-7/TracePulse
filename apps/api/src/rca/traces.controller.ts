import { Controller, Get, Optional, Param, Query, UseGuards } from '@nestjs/common';
import { SpanTreeService } from './span-tree.service';
import { RcaService } from './rca.service';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectAuthorizationService } from '../common/project-authorization.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';

@Controller(['traces', 'v1/traces-view'])
@UseGuards(JwtAuthGuard)
export class TracesController {
  private readonly projectAuth: ProjectAuthorizationService;

  constructor(
    private readonly spanTreeService: SpanTreeService,
    private readonly rcaService: RcaService,
    private readonly prisma: PrismaService,
    @Optional() projectAuth?: ProjectAuthorizationService,
  ) {
    this.projectAuth = projectAuth ?? new ProjectAuthorizationService(this.prisma);
  }

  /**
   * Returns a list of recently ingested traces scoped to the user's project(s).
   */
  @Get('recent')
  async getRecentTraces(
    @CurrentUser() user: any,
    @Query('limit') limit?: string,
    @Query('projectId') projectId?: string,
  ) {
    const scope = await this.projectAuth.resolveUserProjectScope(user.id, projectId);
    const take = limit ? parseInt(limit, 10) : 20;
    return this.spanTreeService.getRecentTraces(take, scope);
  }

  /**
   * Searches ingested traces using structured query syntax (status:, service:, duration:, route:)
   * and explicit filter parameters, strictly isolated to the authenticated user's project(s).
   */
  @Get('search')
  async searchTraces(
    @CurrentUser() user: any,
    @Query('projectId') projectId?: string,
    @Query('q') q?: string,
    @Query('status') status?: string,
    @Query('service') service?: string,
    @Query('minDurationMs') minDurationMs?: string,
    @Query('maxDurationMs') maxDurationMs?: string,
    @Query('minutes') minutes?: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
    @Query('cursor') cursor?: string,
  ) {
    const scope = await this.projectAuth.resolveUserProjectScope(user.id, projectId);

    const parsedMinDuration =
      minDurationMs !== undefined && minDurationMs !== ''
        ? Number(minDurationMs)
        : undefined;
    const parsedMaxDuration =
      maxDurationMs !== undefined && maxDurationMs !== ''
        ? Number(maxDurationMs)
        : undefined;
    const parsedMinutes = minutes ? parseInt(minutes, 10) : 60;
    const parsedLimit = limit ? parseInt(limit, 10) : 25;
    const rawOffset = offset ?? cursor;
    const parsedOffset = rawOffset ? parseInt(rawOffset, 10) : 0;

    return this.spanTreeService.searchTraces(scope, {
      q,
      status,
      service,
      minDurationMs:
        parsedMinDuration !== undefined && Number.isFinite(parsedMinDuration)
          ? parsedMinDuration
          : undefined,
      maxDurationMs:
        parsedMaxDuration !== undefined && Number.isFinite(parsedMaxDuration)
          ? parsedMaxDuration
          : undefined,
      minutes: Number.isFinite(parsedMinutes) ? parsedMinutes : 60,
      limit: Number.isFinite(parsedLimit) ? parsedLimit : 25,
      offset: Number.isFinite(parsedOffset) ? parsedOffset : 0,
    });
  }

  /**
   * Returns reconstructed span tree and critical failure path for a trace within the user's project(s).
   */
  @Get(':traceId/tree')
  async getTraceTree(
    @CurrentUser() user: any,
    @Param('traceId') traceId: string,
    @Query('projectId') projectId?: string,
  ) {
    const scope = await this.projectAuth.resolveUserProjectScope(user.id, projectId);
    const spans = await this.spanTreeService.getTraceSpans(traceId, scope);
    const tree = this.spanTreeService.buildSpanTree(spans);
    const criticalPath = this.spanTreeService.extractCriticalFailurePath(tree);
    const ascii = this.spanTreeService.formatSpanTreeAscii(tree, criticalPath);

    return {
      traceId,
      totalSpans: tree.totalSpans,
      durationMs: tree.durationMs,
      services: tree.services,
      hasErrors: tree.hasErrors,
      criticalPath,
      asciiTree: ascii,
      rootNodes: tree.rootNodes,
    };
  }

  /**
   * Directly runs AI diagnosis on a trace within the user's project(s).
   */
  @Get(':traceId/diagnose')
  @UseGuards(JwtAuthGuard)
  async diagnoseTrace(
    @CurrentUser() user: any,
    @Param('traceId') traceId: string,
    @Query('serviceName') serviceName?: string,
    @Query('projectId') projectId?: string,
  ) {
    const scope = await this.projectAuth.resolveUserProjectScope(user.id, projectId);
    return this.rcaService.diagnoseTrace(traceId, serviceName, scope);
  }
}
