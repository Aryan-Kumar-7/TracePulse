import { SetMetadata } from '@nestjs/common';

export type WorkspaceRole = 'ADMIN' | 'MEMBER' | 'VIEWER';

export const ROLES_KEY = 'roles';

/**
 * Restricts route access to users possessing one of the specified workspace roles.
 */
export const Roles = (...roles: WorkspaceRole[]) => SetMetadata(ROLES_KEY, roles);
