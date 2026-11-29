import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { GithubAppService } from './github-app.service';
import * as crypto from 'crypto';

describe('GithubAppService', () => {
  let service: GithubAppService;
  let configService: ConfigService;
  const originalFetch = global.fetch;

  // Generate an ephemeral test RSA key pair for testing
  const { privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
  });
  const privateKeyPem = privateKey.export({
    type: 'pkcs8',
    format: 'pem',
  }) as string;

  beforeEach(() => {
    configService = {
      get: vi.fn((key: string) => {
        if (key === 'GITHUB_APP_ID') return '123456';
        if (key === 'GITHUB_APP_PRIVATE_KEY') return privateKeyPem;
        if (key === 'GITHUB_APP_SLUG') return 'tracepulse-apm';
        if (key === 'GITHUB_API_BASE_URL') return 'https://api.github.com';
        return undefined;
      }),
    } as unknown as ConfigService;

    service = new GithubAppService(configService);
  });

  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('reports isAppConfigured as true when App ID and Private Key are present', () => {
    expect(service.isAppConfigured()).toBe(true);
  });

  it('reports isAppConfigured as false when credentials are missing', () => {
    const unconfigured = new GithubAppService({
      get: vi.fn(() => undefined),
    } as unknown as ConfigService);
    expect(unconfigured.isAppConfigured()).toBe(false);
  });

  it('generates a valid 3-part RS256 JWT', () => {
    const jwt = service.generateAppJwt();
    const parts = jwt.split('.');
    expect(parts).toHaveLength(3);

    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));

    expect(header.alg).toBe('RS256');
    expect(header.typ).toBe('JWT');
    expect(payload.iss).toBe('123456');
    expect(payload.exp).toBeGreaterThan(payload.iat);
  });

  it('constructs correct installation URL', () => {
    const url = service.getInstallUrl('project-123');
    expect(url).toBe('https://github.com/apps/tracepulse-apm/installations/new?state=project-123');
  });

  it('exchanges installation access token and caches it', async () => {
    const mockTokenResponse = {
      token: 'ghs_mock_installation_token_777',
      expires_at: new Date(Date.now() + 3600 * 1000).toISOString(),
    };

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 201,
      json: vi.fn().mockResolvedValue(mockTokenResponse),
    } as any);

    const token1 = await service.getInstallationAccessToken(98765);
    expect(token1).toBe('ghs_mock_installation_token_777');
    expect(global.fetch).toHaveBeenCalledTimes(1);

    // Second call should hit in-memory cache
    const token2 = await service.getInstallationAccessToken(98765);
    expect(token2).toBe('ghs_mock_installation_token_777');
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('retrieves installation repositories', async () => {
    // 1st fetch: token exchange
    // 2nd fetch: repositories list
    const mockTokenResponse = {
      token: 'ghs_mock_token',
      expires_at: new Date(Date.now() + 3600 * 1000).toISOString(),
    };

    const mockReposResponse = {
      total_count: 2,
      repositories: [
        {
          id: 101,
          name: 'orders-service',
          full_name: 'Aryan-Kumar-7/orders-service',
          owner: { login: 'Aryan-Kumar-7' },
          private: true,
          html_url: 'https://github.com/Aryan-Kumar-7/orders-service',
          default_branch: 'main',
          description: 'Microservice for checkout and orders',
        },
        {
          id: 102,
          name: 'auth-service',
          full_name: 'Aryan-Kumar-7/auth-service',
          owner: { login: 'Aryan-Kumar-7' },
          private: false,
          html_url: 'https://github.com/Aryan-Kumar-7/auth-service',
          default_branch: 'main',
        },
      ],
    };

    global.fetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 201,
        json: vi.fn().mockResolvedValue(mockTokenResponse),
      } as any)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: vi.fn().mockResolvedValue(mockReposResponse),
      } as any);

    const repos = await service.getInstallationRepositories(98765);

    expect(repos).toHaveLength(2);
    expect(repos[0].name).toBe('orders-service');
    expect(repos[0].fullName).toBe('Aryan-Kumar-7/orders-service');
    expect(repos[0].private).toBe(true);
    expect(repos[1].name).toBe('auth-service');
  });

  it('retrieves installation details', async () => {
    const mockDetails = {
      id: 98765,
      account: {
        login: 'Aryan-Kumar-7',
        type: 'User',
        avatar_url: 'https://avatars.githubusercontent.com/u/12345',
      },
      html_url: 'https://github.com/settings/installations/98765',
    };

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: vi.fn().mockResolvedValue(mockDetails),
    } as any);

    const details = await service.getInstallationDetails(98765);

    expect(details.id).toBe(98765);
    expect(details.accountLogin).toBe('Aryan-Kumar-7');
    expect(details.accountType).toBe('User');
    expect(details.accountAvatar).toBe('https://avatars.githubusercontent.com/u/12345');
  });
});
