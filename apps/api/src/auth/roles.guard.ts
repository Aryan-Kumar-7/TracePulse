import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  Optional,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ROLES_KEY, WorkspaceRole } from './roles.decorator';

/**
 * Enforces workspace-level RBAC (`ADMIN` / `MEMBER` / `VIEWER`) declared via `@Roles(...)`.
 * Routes without `@Roles(...)` allow any authenticated user.
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(@Optional() private readonly reflector?: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const handler = context.getHandler();
    const targetClass = context.getClass();

    const requiredRoles = this.reflector
      ? this.reflector.getAllAndOverride<WorkspaceRole[] | undefined>(
          ROLES_KEY,
          [handler, targetClass],
        )
      : (Reflect.getMetadata(ROLES_KEY, handler) as
          | WorkspaceRole[]
          | undefined) ??
        (Reflect.getMetadata(ROLES_KEY, targetClass) as
          | WorkspaceRole[]
          | undefined);

    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }

    const request = context.switchToHttp().getRequest();
    const user = request?.user;

    if (!user || typeof user.role !== 'string') {
      throw new ForbiddenException(
        'Insufficient permissions to access this resource.',
      );
    }

    if (!requiredRoles.includes(user.role as WorkspaceRole)) {
      throw new ForbiddenException(
        `Role "${user.role}" does not have permission to perform this action.`,
      );
    }

    return true;
  }
}
