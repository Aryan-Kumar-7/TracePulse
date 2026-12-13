import 'reflect-metadata';
import { describe, it, expect } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  DisconnectRepoDto,
  InstallCallbackDto,
  LinkRepoDto,
} from './github-integrations.dto';
import {
  ConnectRenderDto,
  ConnectVercelTokenDto,
  LinkRenderServiceDto,
  LinkVercelProjectDto,
  ProjectIdBodyDto,
} from '../../deployments/dto/deploy-integrations.dto';
import { DisconnectSlackDto } from '../../slack/dto/disconnect-slack.dto';
import { MarkAllReadDto } from '../../notifications/dto/mark-all-read.dto';
import { GithubTokenDto } from '../../auth/dto/github-token.dto';

describe('Controller class-validator DTOs', () => {
  it('validates InstallCallbackDto, LinkRepoDto, and DisconnectRepoDto', async () => {
    const validInstall = plainToInstance(InstallCallbackDto, {
      installationId: '12345',
      projectId: 'proj-1',
    });
    expect(validInstall.installationId).toBe(12345);
    expect(await validate(validInstall)).toHaveLength(0);

    const invalidInstall = plainToInstance(InstallCallbackDto, {
      installationId: 0,
    });
    expect((await validate(invalidInstall)).length).toBeGreaterThan(0);

    const invalidLink = plainToInstance(LinkRepoDto, {
      projectId: 'proj-1',
      repoOwner: '',
      repoName: 'api',
    });
    expect((await validate(invalidLink)).length).toBeGreaterThan(0);

    const traversalLink = plainToInstance(LinkRepoDto, {
      projectId: 'proj-1',
      repoOwner: '../victim',
      repoName: 'api',
    });
    expect((await validate(traversalLink)).length).toBeGreaterThan(0);

    const validDisconnect = plainToInstance(DisconnectRepoDto, {
      projectId: 'proj-1',
    });
    expect(await validate(validDisconnect)).toHaveLength(0);
  });

  it('validates deployment, Slack, and notification DTO classes', async () => {
    expect(
      await validate(
        plainToInstance(ConnectVercelTokenDto, {
          projectId: 'proj-1',
          token: 'v_tok',
        }),
      ),
    ).toHaveLength(0);

    expect(
      (
        await validate(
          plainToInstance(LinkVercelProjectDto, {
            projectId: 'proj-1',
            vercelProjectId: '',
            vercelProjectName: 'web',
          }),
        )
      ).length,
    ).toBeGreaterThan(0);

    expect(
      await validate(
        plainToInstance(ConnectRenderDto, {
          projectId: 'proj-1',
          apiKey: 'rnd_123',
        }),
      ),
    ).toHaveLength(0);

    expect(
      await validate(
        plainToInstance(LinkRenderServiceDto, {
          projectId: 'proj-1',
          renderServiceId: 'srv-1',
          renderServiceName: 'api',
        }),
      ),
    ).toHaveLength(0);

    expect(
      await validate(plainToInstance(ProjectIdBodyDto, { projectId: 'proj-1' })),
    ).toHaveLength(0);
    expect(
      await validate(
        plainToInstance(DisconnectSlackDto, { projectId: 'proj-1' }),
      ),
    ).toHaveLength(0);
    expect(await validate(plainToInstance(MarkAllReadDto, {}))).toHaveLength(0);
    expect(
      await validate(plainToInstance(GithubTokenDto, { token: 'ghp_123' })),
    ).toHaveLength(0);
    expect(
      (await validate(plainToInstance(GithubTokenDto, { token: '' }))).length,
    ).toBeGreaterThan(0);
  });
});
