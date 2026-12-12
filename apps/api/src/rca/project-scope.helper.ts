import { PrismaService } from '../prisma/prisma.service';
import { ProjectAuthorizationService } from '../common/project-authorization.service';
import { ClickHouseProjectScope } from './trace-search-query';

/**
 * Resolves and authorizes the ClickHouse project scope for an authenticated user.
 * Delegates to `ProjectAuthorizationService` so authorization rules live in one place.
 */
export async function resolveUserProjectScope(
  prisma: PrismaService,
  userId: string,
  requestedProjectId?: string,
): Promise<ClickHouseProjectScope> {
  return new ProjectAuthorizationService(prisma).resolveUserProjectScope(
    userId,
    requestedProjectId,
  );
}
