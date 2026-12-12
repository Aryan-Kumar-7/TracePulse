import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ClickHouseProjectScope } from './trace-search-query';

/**
 * Resolves and authorizes the ClickHouse project scope for an authenticated user.
 * - When requestedProjectId is supplied, verifies existence and ownership (ownerId === userId).
 * - When omitted, scopes queries to all projects owned by the user.
 * - Legacy untagged/'default' ClickHouse spans are only included for the global default project
 *   so newly registered tenants always start with strict isolation.
 */
export async function resolveUserProjectScope(
  prisma: PrismaService,
  userId: string,
  requestedProjectId?: string,
): Promise<ClickHouseProjectScope> {
  const cleanProjectId = requestedProjectId?.trim() || undefined;

  const globalDefaultProject =
    typeof prisma.project.findFirst === 'function'
      ? await prisma.project.findFirst({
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
    const project = await prisma.project.findUnique({
      where: { id: cleanProjectId },
      select: { id: true, slug: true, ownerId: true },
    });

    if (!project) {
      throw new NotFoundException(
        `Project with ID "${cleanProjectId}" not found.`,
      );
    }

    if (project.ownerId !== userId) {
      throw new ForbiddenException(
        'You do not have permission to access telemetry for this project.',
      );
    }

    return {
      projectIds: [project.id],
      includeLegacyDefault: isLegacyDefaultProject(project),
    };
  }

  const userProjects = await prisma.project.findMany({
    where: { ownerId: userId },
    orderBy: { createdAt: 'asc' },
    select: { id: true, slug: true },
  });

  return {
    projectIds: userProjects.map((p) => p.id),
    includeLegacyDefault: userProjects.some((p) => isLegacyDefaultProject(p)),
  };
}
