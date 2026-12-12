import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ClickHouseProjectScope } from '../rca/trace-search-query';

export interface ResolveOwnedProjectOptions<
  TInclude extends Prisma.ProjectInclude | undefined = undefined,
> {
  include?: TInclude;
  forbiddenMessage?: string;
  notFoundIfNoProjects?: boolean;
  missingFallbackMessage?: string;
}

/**
 * Shared authorization service enforcing single-tenant / project-owner isolation
 * (`ownerId === userId`) across Prisma queries and ClickHouse project scopes.
 */
@Injectable()
export class ProjectAuthorizationService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Asserts that `ownerId === userId`, throwing `ForbiddenException` otherwise.
   */
  assertOwner(
    ownerId: string | undefined | null,
    userId: string,
    forbiddenMessage = 'You do not have permission to access this resource.',
  ): void {
    if (ownerId !== userId) {
      throw new ForbiddenException(forbiddenMessage);
    }
  }

  /**
   * Verifies a specific project exists and belongs to `userId`.
   */
  async verifyProjectOwnership(
    projectId: string,
    userId: string,
    forbiddenMessage = 'You do not have permission to manage this project.',
  ) {
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: { id: true, name: true, slug: true, ownerId: true },
    });

    if (!project) {
      throw new NotFoundException(`Project with ID "${projectId}" not found.`);
    }

    this.assertOwner(project.ownerId, userId, forbiddenMessage);
    return project;
  }

  /**
   * Resolves an owned project by `projectId` (verifying existence & ownership),
   * or falls back to the user's earliest created project when `projectId` is omitted.
   */
  async resolveOwnedProject<
    TInclude extends Prisma.ProjectInclude | undefined = undefined,
  >(
    userId: string,
    projectId?: string,
    options?: ResolveOwnedProjectOptions<TInclude>,
  ): Promise<
    TInclude extends Prisma.ProjectInclude
      ? Prisma.ProjectGetPayload<{ include: TInclude }> | null
      : Prisma.ProjectGetPayload<Record<string, never>> | null
  > {
    const cleanProjectId = projectId?.trim() || undefined;
    const include = options?.include;

    if (cleanProjectId) {
      const project = await this.prisma.project.findUnique({
        where: { id: cleanProjectId },
        ...(include ? { include } : {}),
      });

      if (!project) {
        throw new NotFoundException(
          `Project with ID "${cleanProjectId}" not found.`,
        );
      }

      this.assertOwner(
        project.ownerId,
        userId,
        options?.forbiddenMessage ??
          'You do not have permission to manage this project.',
      );

      return project as any;
    }

    const fallback = await this.prisma.project.findFirst({
      where: { ownerId: userId },
      orderBy: { createdAt: 'asc' },
      ...(include ? { include } : {}),
    });

    if (!fallback && options?.notFoundIfNoProjects) {
      throw new NotFoundException(
        options.missingFallbackMessage ??
          'No project found for the authenticated user.',
      );
    }

    return fallback as any;
  }

  /**
   * Resolves and authorizes the ClickHouse project scope for an authenticated user.
   * - When requestedProjectId is supplied, verifies existence and ownership (`ownerId === userId`).
   * - When omitted, scopes queries to all projects owned by the user.
   * - Legacy untagged/'default' ClickHouse spans are only included for the global default project
   *   so newly registered tenants always start with strict isolation.
   */
  async resolveUserProjectScope(
    userId: string,
    requestedProjectId?: string,
  ): Promise<ClickHouseProjectScope> {
    const cleanProjectId = requestedProjectId?.trim() || undefined;

    const globalDefaultProject =
      typeof this.prisma.project.findFirst === 'function'
        ? await this.prisma.project.findFirst({
            orderBy: { createdAt: 'asc' },
            select: { id: true },
          })
        : null;

    const isLegacyDefaultProject = (project: {
      id: string;
      slug?: string | null;
    }): boolean =>
      project.slug === 'default' ||
      project.slug === 'default-project' ||
      (globalDefaultProject ? globalDefaultProject.id === project.id : false);

    if (cleanProjectId) {
      const project = await this.prisma.project.findUnique({
        where: { id: cleanProjectId },
        select: { id: true, slug: true, ownerId: true },
      });

      if (!project) {
        throw new NotFoundException(
          `Project with ID "${cleanProjectId}" not found.`,
        );
      }

      this.assertOwner(
        project.ownerId,
        userId,
        'You do not have permission to access telemetry for this project.',
      );

      return {
        projectIds: [project.id],
        includeLegacyDefault: isLegacyDefaultProject(project),
      };
    }

    const userProjects = await this.prisma.project.findMany({
      where: { ownerId: userId },
      orderBy: { createdAt: 'asc' },
      select: { id: true, slug: true },
    });

    return {
      projectIds: userProjects.map((p) => p.id),
      includeLegacyDefault: userProjects.some((p) => isLegacyDefaultProject(p)),
    };
  }
}
