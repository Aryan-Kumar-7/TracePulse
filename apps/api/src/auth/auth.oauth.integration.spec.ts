import 'reflect-metadata';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Test } from '@nestjs/testing';
import {
  FastifyAdapter,
  NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import fastifyCookie from '@fastify/cookie';
import { Role } from '@prisma/client';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { buildAuthConfig, createCorsOriginValidator } from '../config/auth.config';

interface InMemoryUser {
  id: string;
  email: string;
  name: string | null;
  passwordHash: string | null;
  githubId: string | null;
  avatarUrl: string | null;
  role: Role;
  createdAt: Date;
  updatedAt: Date;
}

interface InMemoryProject {
  id: string;
  name: string;
  slug: string;
  ownerId: string;
  createdAt: Date;
  updatedAt: Date;
}

function parseSetCookies(headerValue: string | string[] | undefined) {
  const list = Array.isArray(headerValue)
    ? headerValue
    : headerValue
      ? [headerValue]
      : [];
  const map = new Map<string, string>();
  for (const raw of list) {
    const [pair] = raw.split(';');
    const eqIdx = pair.indexOf('=');
    if (eqIdx > 0) {
      map.set(pair.slice(0, eqIdx).trim(), raw);
    }
  }
  return map;
}

function extractCookieValue(rawCookieHeader: string | undefined): string {
  if (!rawCookieHeader) return '';
  const [pair] = rawCookieHeader.split(';');
  const eqIdx = pair.indexOf('=');
  return eqIdx > 0 ? pair.slice(eqIdx + 1).trim() : '';
}

describe('GitHub OAuth HTTP Integration (NestJS + Fastify)', () => {
  let app: NestFastifyApplication;
  let users: InMemoryUser[];
  let projects: InMemoryProject[];
  let apiKeys: any[];
  let redisStore: Map<string, { value: string; expiresAt: number }>;
  let mockRedis: any;
  let mockPrisma: any;
  let originalFetch: typeof global.fetch;
  let failDbOnProjectCreate = false;
  let oauthConfigured = true;

  async function buildTestApp(configured = true) {
    oauthConfigured = configured;
    const authConfig = buildAuthConfig({
      NODE_ENV: 'test',
      FRONTEND_URL: 'http://localhost:3000',
      CORS_ORIGINS: 'http://localhost:3000,http://127.0.0.1:3000',
      ...(configured
        ? {
            GITHUB_CLIENT_ID: 'test-gh-client-id',
            GITHUB_CLIENT_SECRET: 'test-gh-client-secret',
            GITHUB_OAUTH_REDIRECT_URI:
              'http://localhost:4000/v1/auth/github/callback',
          }
        : {}),
    });

    const configService = {
      get: vi.fn((key: string) => (key === 'auth' ? authConfig : undefined)),
      getOrThrow: vi.fn((key: string) => {
        if (key === 'auth') return authConfig;
        throw new Error(`Missing key ${key}`);
      }),
    } as unknown as ConfigService;

    const authService = new AuthService(
      mockPrisma as PrismaService,
      configService,
      mockRedis as RedisService,
    );

    Reflect.defineMetadata('design:paramtypes', [AuthService], AuthController);
    Reflect.defineMetadata(
      'design:paramtypes',
      [AuthService, PrismaService],
      JwtAuthGuard,
    );

    const moduleRef = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        { provide: AuthService, useValue: authService },
        { provide: PrismaService, useValue: mockPrisma },
        { provide: RedisService, useValue: mockRedis },
        { provide: ConfigService, useValue: configService },
        JwtAuthGuard,
      ],
    }).compile();

    const nestApp = moduleRef.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
    );

    await nestApp.register(fastifyCookie as any, {
      secret: authConfig.cookieSecret,
    });

    nestApp.enableCors({
      origin: createCorsOriginValidator(authConfig.corsAllowedOrigins),
      credentials: true,
      methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
    });

    nestApp.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
        forbidNonWhitelisted: false,
      }),
    );

    await nestApp.init();
    await nestApp.getHttpAdapter().getInstance().ready();
    return nestApp;
  }

  beforeEach(async () => {
    originalFetch = global.fetch;
    users = [];
    projects = [];
    apiKeys = [];
    redisStore = new Map();
    failDbOnProjectCreate = false;

    mockRedis = {
      setWithTtl: vi.fn(
        async (key: string, value: string, ttlSeconds: number) => {
          redisStore.set(key, {
            value,
            expiresAt: Date.now() + ttlSeconds * 1000,
          });
        },
      ),
      getAndDelete: vi.fn(async (key: string) => {
        const entry = redisStore.get(key);
        redisStore.delete(key);
        if (!entry || Date.now() > entry.expiresAt) return null;
        return entry.value;
      }),
      deleteKey: vi.fn(async (key: string) => {
        redisStore.delete(key);
      }),
    };

    const attachProjects = (user: InMemoryUser | undefined) => {
      if (!user) return null;
      return {
        ...user,
        projects: projects
          .filter((p) => p.ownerId === user.id)
          .map((p) => ({
            ...p,
            apiKeys: apiKeys.filter((k) => k.projectId === p.id),
            _count: {
              incidents: 0,
              apiKeys: apiKeys.filter((k) => k.projectId === p.id).length,
            },
          })),
      };
    };

    // Transactional snapshot rollback simulation
    mockPrisma = {
      user: {
        findUnique: vi.fn(async ({ where }: any) => {
          if (where.id) return attachProjects(users.find((u) => u.id === where.id));
          if (where.githubId)
            return attachProjects(
              users.find((u) => u.githubId === where.githubId),
            );
          if (where.email)
            return attachProjects(users.find((u) => u.email === where.email));
          return null;
        }),
        create: vi.fn(async ({ data }: any) => {
          if (users.some((u) => u.email === data.email)) {
            throw { code: 'P2002' };
          }
          if (data.githubId && users.some((u) => u.githubId === data.githubId)) {
            throw { code: 'P2002' };
          }
          const created: InMemoryUser = {
            id: `user-${users.length + 1}`,
            email: data.email,
            name: data.name ?? null,
            passwordHash: data.passwordHash ?? null,
            githubId: data.githubId ?? null,
            avatarUrl: data.avatarUrl ?? null,
            role: data.role ?? Role.MEMBER,
            createdAt: new Date(),
            updatedAt: new Date(),
          };
          users.push(created);
          return attachProjects(created);
        }),
        update: vi.fn(async ({ where, data }: any) => {
          const idx = users.findIndex((u) => u.id === where.id);
          if (idx === -1) throw new Error('User not found');
          users[idx] = {
            ...users[idx],
            ...data,
            updatedAt: new Date(),
          };
          return attachProjects(users[idx]);
        }),
      },
      project: {
        findUnique: vi.fn(async ({ where }: any) => {
          return projects.find((p) => p.slug === where.slug) ?? null;
        }),
        create: vi.fn(async ({ data }: any) => {
          if (failDbOnProjectCreate) {
            throw new Error('Simulated PostgreSQL failure during project create');
          }
          const created: InMemoryProject = {
            id: `proj-${projects.length + 1}`,
            name: data.name,
            slug: data.slug,
            ownerId: data.ownerId,
            createdAt: new Date(),
            updatedAt: new Date(),
          };
          projects.push(created);
          return created;
        }),
      },
      apiKey: {
        create: vi.fn(async ({ data }: any) => {
          const created = {
            id: `key-${apiKeys.length + 1}`,
            ...data,
            rateLimit: 1000,
            lastUsedAt: null,
            createdAt: new Date(),
          };
          apiKeys.push(created);
          return created;
        }),
      },
      $transaction: vi.fn(async (cb: (tx: any) => Promise<any>) => {
        const usersSnap = users.map((u) => ({ ...u }));
        const projectsSnap = projects.map((p) => ({ ...p }));
        const keysSnap = apiKeys.map((k) => ({ ...k }));
        try {
          return await cb(mockPrisma);
        } catch (err) {
          users = usersSnap;
          projects = projectsSnap;
          apiKeys = keysSnap;
          throw err;
        }
      }),
    };

    app = await buildTestApp(true);
  });

  afterEach(async () => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
    if (app) {
      await app.close();
    }
  });

  function mockGithubSuccess(profile: Record<string, any>, emails?: any[]) {
    global.fetch = vi.fn().mockImplementation((url: string) => {
      if (url === 'https://github.com/login/oauth/access_token') {
        return Promise.resolve({
          ok: true,
          json: async () => ({ access_token: 'gho_test_token' }),
        });
      }
      if (url === 'https://api.github.com/user') {
        return Promise.resolve({
          ok: true,
          json: async () => profile,
        });
      }
      if (url === 'https://api.github.com/user/emails') {
        return Promise.resolve({
          ok: true,
          json: async () => emails ?? [],
        });
      }
      return Promise.reject(new Error(`Unexpected URL: ${url}`));
    });
  }

  it('completes full GitHub OAuth flow end-to-end: state cookie -> callback -> MEMBER user -> tp_session -> /v1/auth/me', async () => {
    mockGithubSuccess(
      {
        id: 10101,
        login: 'octocat',
        name: 'Octo Cat',
        avatar_url: 'https://avatars.githubusercontent.com/u/10101',
        email: null,
      },
      [{ email: 'octocat@example.com', primary: true, verified: true }],
    );

    // 1. Initiate OAuth
    const initRes = await app.inject({
      method: 'GET',
      url: '/v1/auth/github',
    });

    expect(initRes.statusCode).toBe(302);
    const location = initRes.headers.location as string;
    expect(location).toContain('https://github.com/login/oauth/authorize?');
    const authUrl = new URL(location);
    const state = authUrl.searchParams.get('state')!;
    expect(state).toBeTruthy();

    const initCookies = parseSetCookies(initRes.headers['set-cookie']);
    const oauthStateCookieRaw = initCookies.get('tp_oauth_state');
    expect(oauthStateCookieRaw).toContain('HttpOnly');
    expect(oauthStateCookieRaw).toContain('SameSite=Lax');
    expect(oauthStateCookieRaw).toContain('Path=/v1/auth/github/callback');
    const oauthNonce = extractCookieValue(oauthStateCookieRaw);

    // 2. Callback from GitHub
    const cbRes = await app.inject({
      method: 'GET',
      url: `/v1/auth/github/callback?code=gh_code_abc&state=${encodeURIComponent(state)}`,
      headers: {
        cookie: `tp_oauth_state=${oauthNonce}`,
      },
    });

    expect(cbRes.statusCode).toBe(302);
    expect(cbRes.headers.location).toBe('http://localhost:3000/?login=success');

    const cbCookies = parseSetCookies(cbRes.headers['set-cookie']);
    expect(cbCookies.get('tp_oauth_state')).toContain(
      'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
    );
    expect(cbCookies.get('tp_oauth_state')).toContain(
      'Path=/v1/auth/github/callback',
    );
    const sessionCookieRaw = cbCookies.get('tp_session');
    expect(sessionCookieRaw).toContain('HttpOnly');
    expect(sessionCookieRaw).toContain('SameSite=Lax');
    expect(sessionCookieRaw).toContain('Path=/');
    const sessionJwt = extractCookieValue(sessionCookieRaw);
    expect(sessionJwt.split('.')).toHaveLength(3);

    // 3. Replay with the same state must fail cleanly
    const replayRes = await app.inject({
      method: 'GET',
      url: `/v1/auth/github/callback?code=gh_code_abc&state=${encodeURIComponent(state)}`,
      headers: {
        cookie: `tp_oauth_state=${oauthNonce}`,
      },
    });
    expect(replayRes.statusCode).toBe(302);
    expect(replayRes.headers.location).toBe(
      'http://localhost:3000/login?error=expired_state',
    );

    // 4. Authenticated /v1/auth/me using tp_session cookie
    const meRes = await app.inject({
      method: 'GET',
      url: '/v1/auth/me',
      headers: {
        cookie: `tp_session=${sessionJwt}`,
      },
    });
    expect(meRes.statusCode).toBe(200);
    const meBody = meRes.json();
    expect(meBody.user.email).toBe('octocat@example.com');
    expect(meBody.user.role).toBe(Role.MEMBER);
    expect(meBody.user.githubId).toBe('10101');
    expect(meBody.projects).toHaveLength(1);
    expect(meBody.projects[0].apiKeys).toHaveLength(1);
  });

  it('rejects CSRF mismatch (missing or wrong tp_oauth_state cookie) and cancellation cleanly', async () => {
    const initRes = await app.inject({ method: 'GET', url: '/v1/auth/github' });
    const state = new URL(initRes.headers.location as string).searchParams.get('state')!;

    // Missing cookie -> invalid_state
    const missingCookieRes = await app.inject({
      method: 'GET',
      url: `/v1/auth/github/callback?code=gh_code&state=${encodeURIComponent(state)}`,
    });
    expect(missingCookieRes.statusCode).toBe(302);
    expect(missingCookieRes.headers.location).toBe(
      'http://localhost:3000/login?error=invalid_state',
    );

    // User cancels authorization -> access_denied
    const initRes2 = await app.inject({ method: 'GET', url: '/v1/auth/github' });
    const state2 = new URL(initRes2.headers.location as string).searchParams.get('state')!;
    const cancelRes = await app.inject({
      method: 'GET',
      url: `/v1/auth/github/callback?error=access_denied&state=${encodeURIComponent(state2)}`,
    });
    expect(cancelRes.statusCode).toBe(302);
    expect(cancelRes.headers.location).toBe(
      'http://localhost:3000/login?error=access_denied',
    );
    expect(redisStore.has(`oauth:github:state:${state2}`)).toBe(false);
  });

  it('handles negative scenarios: unconfigured OAuth, no verified email, account conflict, GitHub API failure, Redis failure, and DB rollback', async () => {
    // 1. No verified email
    mockGithubSuccess(
      { id: 202, login: 'noemail', name: 'No Email', email: null },
      [{ email: 'unverified@example.com', primary: true, verified: false }],
    );
    let init = await app.inject({ method: 'GET', url: '/v1/auth/github' });
    let state = new URL(init.headers.location as string).searchParams.get('state')!;
    let nonce = extractCookieValue(
      parseSetCookies(init.headers['set-cookie']).get('tp_oauth_state'),
    );
    let cb = await app.inject({
      method: 'GET',
      url: `/v1/auth/github/callback?code=c1&state=${encodeURIComponent(state)}`,
      headers: { cookie: `tp_oauth_state=${nonce}` },
    });
    expect(cb.headers.location).toBe(
      'http://localhost:3000/login?error=no_verified_email',
    );
    expect(users).toHaveLength(0);

    // 2. Existing password user -> account_conflict (no silent linking)
    users.push({
      id: 'pw-user-1',
      email: 'alice@example.com',
      name: 'Alice',
      passwordHash: '$2a$10$hashedpw',
      githubId: null,
      avatarUrl: null,
      role: Role.ADMIN,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    mockGithubSuccess({
      id: 303,
      login: 'alicegh',
      name: 'Alice GH',
      email: 'alice@example.com',
    });
    init = await app.inject({ method: 'GET', url: '/v1/auth/github' });
    state = new URL(init.headers.location as string).searchParams.get('state')!;
    nonce = extractCookieValue(
      parseSetCookies(init.headers['set-cookie']).get('tp_oauth_state'),
    );
    cb = await app.inject({
      method: 'GET',
      url: `/v1/auth/github/callback?code=c2&state=${encodeURIComponent(state)}`,
      headers: { cookie: `tp_oauth_state=${nonce}` },
    });
    expect(cb.headers.location).toBe(
      'http://localhost:3000/login?error=account_conflict',
    );
    expect(users[0].githubId).toBeNull();

    // 3. GitHub API failure
    global.fetch = vi.fn().mockRejectedValueOnce(new Error('ECONNREFUSED github.com'));
    init = await app.inject({ method: 'GET', url: '/v1/auth/github' });
    state = new URL(init.headers.location as string).searchParams.get('state')!;
    nonce = extractCookieValue(
      parseSetCookies(init.headers['set-cookie']).get('tp_oauth_state'),
    );
    cb = await app.inject({
      method: 'GET',
      url: `/v1/auth/github/callback?code=c3&state=${encodeURIComponent(state)}`,
      headers: { cookie: `tp_oauth_state=${nonce}` },
    });
    expect(cb.headers.location).toBe(
      'http://localhost:3000/login?error=oauth_failed',
    );

    // 4. Database provisioning failure rolls back transaction (no orphaned user)
    failDbOnProjectCreate = true;
    mockGithubSuccess({
      id: 404,
      login: 'dbfail',
      name: 'DB Fail',
      email: 'dbfail@example.com',
    });
    init = await app.inject({ method: 'GET', url: '/v1/auth/github' });
    state = new URL(init.headers.location as string).searchParams.get('state')!;
    nonce = extractCookieValue(
      parseSetCookies(init.headers['set-cookie']).get('tp_oauth_state'),
    );
    cb = await app.inject({
      method: 'GET',
      url: `/v1/auth/github/callback?code=c4&state=${encodeURIComponent(state)}`,
      headers: { cookie: `tp_oauth_state=${nonce}` },
    });
    expect(cb.headers.location).toBe(
      'http://localhost:3000/login?error=oauth_failed',
    );
    expect(users.find((u) => u.email === 'dbfail@example.com')).toBeUndefined();
    failDbOnProjectCreate = false;

    // 5. Redis unavailable on callback
    mockRedis.getAndDelete.mockRejectedValueOnce(new Error('Redis connection closed'));
    cb = await app.inject({
      method: 'GET',
      url: `/v1/auth/github/callback?code=c5&state=some-state`,
      headers: { cookie: `tp_oauth_state=some-nonce` },
    });
    expect(cb.headers.location).toBe(
      'http://localhost:3000/login?error=oauth_failed',
    );

    // 5b. Redis unavailable on initiation -> redirects cleanly to oauth_failed
    mockRedis.setWithTtl.mockRejectedValueOnce(new Error('Redis connection closed'));
    const initRedisDown = await app.inject({
      method: 'GET',
      url: '/v1/auth/github',
    });
    expect(initRedisDown.statusCode).toBe(302);
    expect(initRedisDown.headers.location).toBe(
      'http://localhost:3000/login?error=oauth_failed',
    );

    // 5c. Redis unavailable on cancellation -> clears cookie and preserves access_denied
    mockRedis.deleteKey.mockRejectedValueOnce(new Error('Redis connection closed'));
    const cancelRedisDown = await app.inject({
      method: 'GET',
      url: '/v1/auth/github/callback?error=access_denied&state=some-state',
      headers: { cookie: 'tp_oauth_state=some-nonce' },
    });
    expect(cancelRedisDown.statusCode).toBe(302);
    expect(cancelRedisDown.headers.location).toBe(
      'http://localhost:3000/login?error=access_denied',
    );
    expect(
      parseSetCookies(cancelRedisDown.headers['set-cookie']).get('tp_oauth_state'),
    ).toContain('Expires=Thu, 01 Jan 1970 00:00:00 GMT');

    // 5d. GitHub /user/emails non-OK HTTP response -> maps to oauth_failed (not no_verified_email)
    global.fetch = vi.fn().mockImplementation((url: string) => {
      if (url === 'https://github.com/login/oauth/access_token') {
        return Promise.resolve({
          ok: true,
          json: async () => ({ access_token: 'gho_test_token' }),
        });
      }
      if (url === 'https://api.github.com/user') {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            id: 505,
            login: 'email503',
            name: 'Email 503',
            email: null,
          }),
        });
      }
      if (url === 'https://api.github.com/user/emails') {
        return Promise.resolve({ ok: false, status: 503 });
      }
      return Promise.reject(new Error(`Unexpected URL: ${url}`));
    });
    init = await app.inject({ method: 'GET', url: '/v1/auth/github' });
    state = new URL(init.headers.location as string).searchParams.get('state')!;
    nonce = extractCookieValue(
      parseSetCookies(init.headers['set-cookie']).get('tp_oauth_state'),
    );
    cb = await app.inject({
      method: 'GET',
      url: `/v1/auth/github/callback?code=c5d&state=${encodeURIComponent(state)}`,
      headers: { cookie: `tp_oauth_state=${nonce}` },
    });
    expect(cb.statusCode).toBe(302);
    expect(cb.headers.location).toBe(
      'http://localhost:3000/login?error=oauth_failed',
    );

    // 5e. GitHub /user/emails network error -> maps to oauth_failed (not no_verified_email)
    global.fetch = vi.fn().mockImplementation((url: string) => {
      if (url === 'https://github.com/login/oauth/access_token') {
        return Promise.resolve({
          ok: true,
          json: async () => ({ access_token: 'gho_test_token' }),
        });
      }
      if (url === 'https://api.github.com/user') {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            id: 506,
            login: 'emailneterr',
            name: 'Email NetErr',
            email: null,
          }),
        });
      }
      if (url === 'https://api.github.com/user/emails') {
        return Promise.reject(new Error('network error'));
      }
      return Promise.reject(new Error(`Unexpected URL: ${url}`));
    });
    init = await app.inject({ method: 'GET', url: '/v1/auth/github' });
    state = new URL(init.headers.location as string).searchParams.get('state')!;
    nonce = extractCookieValue(
      parseSetCookies(init.headers['set-cookie']).get('tp_oauth_state'),
    );
    cb = await app.inject({
      method: 'GET',
      url: `/v1/auth/github/callback?code=c5e&state=${encodeURIComponent(state)}`,
      headers: { cookie: `tp_oauth_state=${nonce}` },
    });
    expect(cb.statusCode).toBe(302);
    expect(cb.headers.location).toBe(
      'http://localhost:3000/login?error=oauth_failed',
    );

    // 6. Unconfigured GitHub OAuth credentials
    await app.close();
    app = await buildTestApp(false);
    const unconfiguredRes = await app.inject({
      method: 'GET',
      url: '/v1/auth/github',
    });
    expect(unconfiguredRes.statusCode).toBe(302);
    expect(unconfiguredRes.headers.location).toBe(
      'http://localhost:3000/login?error=oauth_not_configured',
    );
  });

  it('enforces CORS allowlist over HTTP and preserves email/password register, login, and logout', async () => {
    // Allowed origin
    const allowedCors = await app.inject({
      method: 'GET',
      url: '/v1/auth/me',
      headers: { origin: 'http://localhost:3000' },
    });
    expect(allowedCors.headers['access-control-allow-origin']).toBe(
      'http://localhost:3000',
    );
    expect(allowedCors.headers['access-control-allow-credentials']).toBe('true');

    // Rejected origin
    const rejectedCors = await app.inject({
      method: 'GET',
      url: '/v1/auth/me',
      headers: { origin: 'https://evil.example.com' },
    });
    expect(rejectedCors.headers['access-control-allow-origin']).toBeUndefined();
    expect(rejectedCors.headers['access-control-allow-credentials']).toBeUndefined();

    // Email/password register -> login -> me -> logout
    const regRes = await app.inject({
      method: 'POST',
      url: '/v1/auth/register',
      payload: {
        email: 'dev@tracepulse.io',
        password: 'StrongPassword123',
        name: 'Dev User',
      },
    });
    expect(regRes.statusCode).toBe(201);
    const loginRes = await app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      payload: {
        email: 'dev@tracepulse.io',
        password: 'StrongPassword123',
      },
    });
    expect(loginRes.statusCode).toBe(200);
    const sessionJwt = extractCookieValue(
      parseSetCookies(loginRes.headers['set-cookie']).get('tp_session'),
    );

    const meRes = await app.inject({
      method: 'GET',
      url: '/v1/auth/me',
      headers: { cookie: `tp_session=${sessionJwt}` },
    });
    expect(meRes.statusCode).toBe(200);
    expect(meRes.json().user.email).toBe('dev@tracepulse.io');

    const logoutRes = await app.inject({
      method: 'POST',
      url: '/v1/auth/logout',
    });
    expect(logoutRes.statusCode).toBe(200);
    const clearedSession = parseSetCookies(logoutRes.headers['set-cookie']).get(
      'tp_session',
    );
    expect(clearedSession).toContain('Expires=Thu, 01 Jan 1970 00:00:00 GMT');
    expect(clearedSession).toContain('Path=/');
  });
});
