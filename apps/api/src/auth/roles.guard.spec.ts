import 'reflect-metadata';
import { describe, it, expect } from 'vitest';
import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { ROLES_KEY } from './roles.decorator';
import { RolesGuard } from './roles.guard';
import { UsersController } from '../users/users.controller';
import { ProjectsController } from '../projects/projects.controller';
import { IncidentsController } from '../rca/incidents.controller';
import { AnomalyController } from '../anomaly/anomaly.controller';
import { GithubIntegrationsController } from '../github/github-integrations.controller';
import { SlackIntegrationsController } from '../slack/slack-integrations.controller';
import { DeployIntegrationsController } from '../deployments/deploy-integrations.controller';
import { DeploymentsController } from '../deployments/deployments.controller';

function createHttpContext(handler: any, targetClass: any, user?: any): ExecutionContext {
  return {
    getHandler: () => handler,
    getClass: () => targetClass,
    switchToHttp: () => ({
      getRequest: () => ({ user }),
    }),
  } as unknown as ExecutionContext;
}

describe('RolesGuard & RBAC Metadata', () => {
  const guard = new RolesGuard();

  it('blocks VIEWER and MEMBER from @Roles("ADMIN") routes and allows ADMIN', () => {
    const handler = UsersController.prototype.updateUserRole;

    expect(() =>
      guard.canActivate(createHttpContext(handler, UsersController, { id: 'u1', role: 'VIEWER' })),
    ).toThrow(ForbiddenException);

    expect(() =>
      guard.canActivate(createHttpContext(handler, UsersController, { id: 'u2', role: 'MEMBER' })),
    ).toThrow(ForbiddenException);

    expect(
      guard.canActivate(createHttpContext(handler, UsersController, { id: 'u3', role: 'ADMIN' })),
    ).toBe(true);
  });

  it('blocks VIEWER from @Roles("ADMIN", "MEMBER") mutating routes while allowing MEMBER and ADMIN', () => {
    const mutatingHandlers: Array<[any, any]> = [
      [ProjectsController.prototype.createProject, ProjectsController],
      [ProjectsController.prototype.deleteProject, ProjectsController],
      [ProjectsController.prototype.createApiKey, ProjectsController],
      [ProjectsController.prototype.revokeApiKey, ProjectsController],
      [IncidentsController.prototype.createGithubIssue, IncidentsController],
      [IncidentsController.prototype.updateIncidentStatus, IncidentsController],
      [IncidentsController.prototype.diagnoseIncident, IncidentsController],
      [AnomalyController.prototype.triggerAnomalyCheck, AnomalyController],
      [GithubIntegrationsController.prototype.handleInstallation, GithubIntegrationsController],
      [GithubIntegrationsController.prototype.disconnect, GithubIntegrationsController],
      [SlackIntegrationsController.prototype.createSlackChannel, SlackIntegrationsController],
      [SlackIntegrationsController.prototype.disconnect, SlackIntegrationsController],
      [DeployIntegrationsController.prototype.disconnectVercel, DeployIntegrationsController],
      [DeployIntegrationsController.prototype.disconnectRender, DeployIntegrationsController],
      [DeploymentsController.prototype.createConnection, DeploymentsController],
      [DeploymentsController.prototype.revealSecret, DeploymentsController],
      [DeploymentsController.prototype.rotateSecret, DeploymentsController],
      [DeploymentsController.prototype.deleteConnection, DeploymentsController],
    ];

    for (const [handler, ctrl] of mutatingHandlers) {
      const roles = Reflect.getMetadata(ROLES_KEY, handler);
      expect(roles).toEqual(['ADMIN', 'MEMBER']);

      expect(() =>
        guard.canActivate(createHttpContext(handler, ctrl, { id: 'v1', role: 'VIEWER' })),
      ).toThrow(ForbiddenException);

      expect(
        guard.canActivate(createHttpContext(handler, ctrl, { id: 'm1', role: 'MEMBER' })),
      ).toBe(true);
    }
  });

  it('requires ADMIN role on listUsers, updateUserRole, and inviteUser', () => {
    expect(Reflect.getMetadata(ROLES_KEY, UsersController.prototype.listUsers)).toEqual(['ADMIN']);
    expect(Reflect.getMetadata(ROLES_KEY, UsersController.prototype.updateUserRole)).toEqual(['ADMIN']);
    expect(Reflect.getMetadata(ROLES_KEY, UsersController.prototype.inviteUser)).toEqual(['ADMIN']);
  });

  it('allows any authenticated user on unannotated read endpoints', () => {
    const handler = ProjectsController.prototype.listProjects;
    expect(
      guard.canActivate(createHttpContext(handler, ProjectsController, { id: 'v1', role: 'VIEWER' })),
    ).toBe(true);
  });
});
