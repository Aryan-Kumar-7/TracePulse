import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { AuthService, GithubOAuthException } from './auth.service';
import { ConflictException, UnauthorizedException } from '@nestjs/common';
import { Role } from '@prisma/client';

describe('AuthService', () => {
  let service: AuthService;
  let mockPrisma: any;
  let mockConfig: any;
  let mockRedis: any;
  let redisStore: Map<string, { value: string; expiresAt: number }>;
  let originalFetch: typeof global.fetch;

  beforeEach(() => {
    originalFetch = global.fetch;
    redisStore = new Map();

    mockPrisma = {
      user: {
        findUnique: vi.fn(),
        findFirst: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
      },
      project: {
        create: vi.fn(),
        findUnique: vi.fn(),
        findFirst: vi.fn(),
      },
      apiKey: {
        create: vi.fn(),
        findUnique: vi.fn(),
      },
      $transaction: vi.fn(async (cb: (tx: any) => Promise<any>) => cb(mockPrisma)),
    };

    const configValues: Record<string, string> = {
      GITHUB_CLIENT_ID: 'gh_client_id_test',
      GITHUB_CLIENT_SECRET: 'gh_client_secret_test',
      GITHUB_OAUTH_REDIRECT_URI: 'http://localhost:4000/v1/auth/github/callback',
      FRONTEND_URL: 'http://localhost:3000',
    };

    mockConfig = {
      get: vi.fn((key: string) => configValues[key]),
    };

    mockRedis = {
      setWithTtl: vi.fn(async (key: string, value: string, ttlSeconds: number) => {
        redisStore.set(key, {
          value,
          expiresAt: Date.now() + ttlSeconds * 1000,
        });
      }),
      getAndDelete: vi.fn(async (key: string) => {
        const entry = redisStore.get(key);
        redisStore.delete(key);
        if (!entry) return null;
        if (Date.now() > entry.expiresAt) return null;
        return entry.value;
      }),
      deleteKey: vi.fn(async (key: string) => {
        redisStore.delete(key);
      }),
    };

    service = new AuthService(
      mockPrisma as any,
      mockConfig as any,
      mockRedis as any,
    );
  });

  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  describe('Password Hashing', () => {
    it('hashes plaintext password using bcrypt with salt', async () => {
      const plaintext = 'Secret123!';
      const hash = await service.hashPassword(plaintext);

      expect(hash).toBeDefined();
      expect(hash).not.toBe(plaintext);
      expect(hash).toMatch(/^\$2[aby]\$\d+\$/);
    });

    it('generates different salt hashes for identical plaintext passwords', async () => {
      const plaintext = 'SamePassword456';
      const hash1 = await service.hashPassword(plaintext);
      const hash2 = await service.hashPassword(plaintext);

      expect(hash1).not.toBe(hash2);
      expect(await service.verifyPassword(plaintext, hash1)).toBe(true);
      expect(await service.verifyPassword(plaintext, hash2)).toBe(true);
    });

    it('verifies correct password returns true, incorrect returns false', async () => {
      const password = 'CorrectPassword789';
      const hash = await service.hashPassword(password);

      expect(await service.verifyPassword(password, hash)).toBe(true);
      expect(await service.verifyPassword('WrongPassword', hash)).toBe(false);
    });
  });

  describe('JWT Session Tokens', () => {
    it('mints and verifies a signed JWT session token', () => {
      const payload = {
        sub: 'user-uuid-1234',
        email: 'alice@example.com',
        role: 'ADMIN',
      };

      const token = service.signToken(payload);
      expect(typeof token).toBe('string');
      expect(token.split('.')).toHaveLength(3);

      const verified = service.verifyToken(token);
      expect(verified.sub).toBe(payload.sub);
      expect(verified.email).toBe(payload.email);
      expect(verified.role).toBe(payload.role);
    });

    it('throws error when verifying tampered or invalid token', () => {
      expect(() => service.verifyToken('invalid.token.signature')).toThrow();
    });
  });

  describe('Sanitize User', () => {
    it('strips passwordHash and returns public fields', () => {
      const rawUser = {
        id: 'user-1',
        email: 'bob@example.com',
        passwordHash: '$2a$10$hashedsecretstring',
        name: 'Bob',
        role: 'ADMIN',
        avatarUrl: 'https://example.com/avatar.png',
        githubId: '12345',
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      const sanitized = service.sanitizeUser(rawUser);
      expect((sanitized as any).passwordHash).toBeUndefined();
      expect(sanitized.id).toBe(rawUser.id);
      expect(sanitized.email).toBe(rawUser.email);
      expect(sanitized.name).toBe(rawUser.name);
    });
  });

  describe('Registration & Login', () => {
    it('throws ConflictException if email is already registered', async () => {
      mockPrisma.user.findUnique.mockResolvedValueOnce({
        id: 'existing-id',
        email: 'duplicate@tracepulse.io',
      });

      await expect(
        service.register({
          email: 'duplicate@tracepulse.io',
          password: 'Password123',
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('registers user, hashes password, and auto-provisions personal project with API key', async () => {
      mockPrisma.user.findUnique.mockResolvedValueOnce(null);
      mockPrisma.user.create.mockResolvedValueOnce({
        id: 'new-user-id',
        email: 'dev@tracepulse.io',
        name: 'Developer',
        role: 'ADMIN',
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      mockPrisma.project.create.mockResolvedValueOnce({
        id: 'proj-1',
        name: "Developer's Project",
        slug: 'dev-1234',
        ownerId: 'new-user-id',
      });
      mockPrisma.apiKey.create.mockResolvedValueOnce({
        id: 'key-1',
        name: 'Default Ingestion Key',
        prefix: 'tp_live_abc123...',
        keyHash: 'hash',
      });

      const res = await service.register({
        email: 'dev@tracepulse.io',
        password: 'SecurePassword123',
        name: 'Developer',
      });

      expect(res.user.email).toBe('dev@tracepulse.io');
      expect(res.project.id).toBe('proj-1');
      expect(res.defaultApiKey).toMatch(/^tp_live_/);
      expect(res.token).toBeDefined();
    });

    it('rejects login with wrong password', async () => {
      const hash = await service.hashPassword('CorrectPassword123');
      mockPrisma.user.findUnique.mockResolvedValueOnce({
        id: 'user-id',
        email: 'test@tracepulse.io',
        passwordHash: hash,
        projects: [],
      });

      await expect(
        service.login({
          email: 'test@tracepulse.io',
          password: 'WrongPassword456',
        }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('verifies real GitHub token with GitHub API, provisions account, and returns session', async () => {
      // Mock global fetch to return verified GitHub user
      const originalFetch = global.fetch;
      global.fetch = vi.fn().mockImplementation((url: string) => {
        if (url.includes('/user/emails')) {
          return Promise.resolve({
            ok: true,
            json: async () => [{ email: 'octocat@github.com', primary: true, verified: true }],
          });
        }
        return Promise.resolve({
          ok: true,
          json: async () => ({
            id: 583231,
            login: 'octocat',
            name: 'The Octocat',
            avatar_url: 'https://avatars.githubusercontent.com/u/583231?v=4',
            email: 'octocat@github.com',
          }),
        });
      });

      mockPrisma.user.findFirst.mockResolvedValueOnce(null);
      mockPrisma.user.create.mockResolvedValueOnce({
        id: 'real-gh-user',
        email: 'octocat@github.com',
        name: 'The Octocat',
        githubId: '583231',
        avatarUrl: 'https://avatars.githubusercontent.com/u/583231?v=4',
        role: 'ADMIN',
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      mockPrisma.project.create.mockResolvedValueOnce({
        id: 'gh-proj-1',
        name: "The Octocat's Project",
        slug: 'octocat-1234',
        ownerId: 'real-gh-user',
      });
      mockPrisma.apiKey.create.mockResolvedValueOnce({
        id: 'key-dev',
        name: 'Default Ingestion Key',
        prefix: 'tp_live_dev...',
        keyHash: 'hash',
      });

      const res = await service.verifyAndLoginWithGithubToken('ghp_mockSecretToken12345');

      expect(res.user.email).toBe('octocat@github.com');
      expect(res.user.avatarUrl).toBe('https://avatars.githubusercontent.com/u/583231?v=4');
      expect(res.token).toBeDefined();
      expect(res.project.id).toBe('gh-proj-1');

      global.fetch = originalFetch;
    });

    it('rejects invalid GitHub token with UnauthorizedException', async () => {
      const originalFetch = global.fetch;
      global.fetch = vi.fn().mockResolvedValueOnce({
        ok: false,
        status: 401,
        statusText: 'Unauthorized',
      });

      await expect(
        service.verifyAndLoginWithGithubToken('ghp_invalid_token'),
      ).rejects.toThrow(UnauthorizedException);

      global.fetch = originalFetch;
    });

    it('rejects PAT login email takeover against existing password-protected user', async () => {
      const originalFetch = global.fetch;
      global.fetch = vi.fn().mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          id: 999001,
          login: 'attacker',
          name: 'Attacker',
          avatar_url: null,
          email: 'victim@tracepulse.io',
        }),
      });

      mockPrisma.user.findUnique
        .mockResolvedValueOnce(null) // not found by githubId
        .mockResolvedValueOnce({
          id: 'victim-1',
          email: 'victim@tracepulse.io',
          passwordHash: '$2a$10$hash',
          githubId: null,
          role: 'ADMIN',
          projects: [],
        });

      await expect(
        service.verifyAndLoginWithGithubToken('ghp_attacker_token'),
      ).rejects.toThrow(ConflictException);
      expect(mockPrisma.user.update).not.toHaveBeenCalled();

      global.fetch = originalFetch;
    });
  });

  describe('GitHub OAuth Phase 1 (State, Verified Email, Safe Linking, Role)', () => {
    const mockGithubFetch = (options: {
      profile?: Record<string, any>;
      emails?: Array<{ email: string; primary: boolean; verified: boolean }>;
      emailsOk?: boolean;
    }) => {
      global.fetch = vi.fn().mockImplementation((url: string) => {
        if (url === 'https://github.com/login/oauth/access_token') {
          return Promise.resolve({
            ok: true,
            json: async () => ({ access_token: 'gho_ephemeral_token' }),
          });
        }
        if (url === 'https://api.github.com/user') {
          return Promise.resolve({
            ok: true,
            json: async () =>
              options.profile ?? {
                id: 9001,
                login: 'octodev',
                name: 'Octo Dev',
                avatar_url: 'https://avatars.githubusercontent.com/u/9001?v=4',
                email: null,
              },
          });
        }
        if (url === 'https://api.github.com/user/emails') {
          return Promise.resolve({
            ok: options.emailsOk ?? true,
            json: async () => options.emails ?? [],
          });
        }
        return Promise.reject(new Error(`Unexpected fetch URL: ${url}`));
      });
    };

    it('generates cryptographic OAuth state stored in Redis with 10-minute TTL and validates valid state', async () => {
      const { url, state, browserNonce } = await service.initiateGithubOAuth();

      expect(state.length).toBeGreaterThanOrEqual(32);
      expect(browserNonce.length).toBeGreaterThanOrEqual(32);
      expect(url).toContain('https://github.com/login/oauth/authorize?');
      expect(url).toContain(`state=${encodeURIComponent(state)}`);
      expect(mockRedis.setWithTtl).toHaveBeenCalledWith(
        `oauth:github:state:${state}`,
        expect.any(String),
        600,
      );

      mockGithubFetch({
        profile: {
          id: 9001,
          login: 'octodev',
          name: 'Octo Dev',
          avatar_url: 'https://avatars.githubusercontent.com/u/9001',
          email: 'octodev@example.com',
        },
      });
      mockPrisma.user.findUnique.mockResolvedValue(null);
      mockPrisma.project.findUnique.mockResolvedValueOnce(null);
      mockPrisma.user.create.mockResolvedValueOnce({
        id: 'u-valid-state',
        email: 'octodev@example.com',
        name: 'Octo Dev',
        githubId: '9001',
        avatarUrl: 'https://avatars.githubusercontent.com/u/9001',
        role: Role.MEMBER,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      mockPrisma.project.create.mockResolvedValueOnce({
        id: 'p-1',
        name: "Octo Dev's Project",
        slug: 'octodev-1234',
        ownerId: 'u-valid-state',
      });
      mockPrisma.apiKey.create.mockResolvedValueOnce({ id: 'k-1' });

      const result = await service.handleGithubCallback(
        'gh_code_123',
        state,
        browserNonce,
      );

      expect(result.token).toBeDefined();
      expect(result.user.email).toBe('octodev@example.com');
      expect(mockRedis.getAndDelete).toHaveBeenCalledWith(
        `oauth:github:state:${state}`,
      );
    });

    it('rejects missing OAuth state before contacting GitHub', async () => {
      const fetchSpy = vi.fn();
      global.fetch = fetchSpy;

      await expect(
        service.handleGithubCallback('gh_code_123', undefined, 'some-nonce'),
      ).rejects.toThrow(UnauthorizedException);

      await expect(
        service.handleGithubCallback('gh_code_123', '   ', 'some-nonce'),
      ).rejects.toThrow(UnauthorizedException);

      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('rejects invalid OAuth state or mismatched browser cookie nonce', async () => {
      const { state, browserNonce } = await service.initiateGithubOAuth();

      // Unknown state
      await expect(
        service.handleGithubCallback('gh_code_123', 'forged-state', browserNonce),
      ).rejects.toThrow(UnauthorizedException);

      // Valid state in Redis, wrong browser cookie nonce
      await expect(
        service.handleGithubCallback('gh_code_123', state, 'wrong-browser-nonce'),
      ).rejects.toThrow(UnauthorizedException);

      // Missing browser cookie nonce
      const second = await service.initiateGithubOAuth();
      await expect(
        service.handleGithubCallback('gh_code_123', second.state, undefined),
      ).rejects.toThrow(UnauthorizedException);
      expect(redisStore.has(`oauth:github:state:${second.state}`)).toBe(false);
    });

    it('rejects expired OAuth state', async () => {
      const { state, browserNonce } = await service.initiateGithubOAuth();
      const key = `oauth:github:state:${state}`;
      const existing = redisStore.get(key)!;
      redisStore.set(key, {
        ...existing,
        expiresAt: Date.now() - 1000, // expired
      });

      await expect(
        service.handleGithubCallback('gh_code_123', state, browserNonce),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('rejects reused OAuth state (atomic replay prevention)', async () => {
      const { state, browserNonce } = await service.initiateGithubOAuth();

      mockGithubFetch({
        profile: {
          id: 9001,
          login: 'octodev',
          name: 'Octo Dev',
          avatar_url: null,
          email: 'octodev@example.com',
        },
      });
      mockPrisma.user.findUnique.mockResolvedValue(null);
      mockPrisma.project.findUnique.mockResolvedValueOnce(null);
      mockPrisma.user.create.mockResolvedValueOnce({
        id: 'u-1',
        email: 'octodev@example.com',
        name: 'Octo Dev',
        githubId: '9001',
        role: Role.MEMBER,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      mockPrisma.project.create.mockResolvedValueOnce({
        id: 'p-1',
        slug: 'octodev-1234',
        ownerId: 'u-1',
      });
      mockPrisma.apiKey.create.mockResolvedValueOnce({ id: 'k-1' });

      // First callback succeeds and consumes state
      await service.handleGithubCallback('gh_code_123', state, browserNonce);

      // Replay with the same state & cookie must fail
      await expect(
        service.handleGithubCallback('gh_code_123', state, browserNonce),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('prefers primary verified email when profile.email is unavailable', async () => {
      const { state, browserNonce } = await service.initiateGithubOAuth();

      mockGithubFetch({
        profile: {
          id: 4242,
          login: 'primaryuser',
          name: 'Primary User',
          avatar_url: null,
          email: null,
        },
        emails: [
          { email: 'unverified@example.com', primary: false, verified: false },
          { email: 'secondary@example.com', primary: false, verified: true },
          { email: 'Primary@Example.com', primary: true, verified: true },
        ],
      });

      mockPrisma.user.findUnique.mockResolvedValue(null);
      mockPrisma.project.findUnique.mockResolvedValueOnce(null);
      mockPrisma.user.create.mockResolvedValueOnce({
        id: 'u-primary',
        email: 'primary@example.com',
        name: 'Primary User',
        githubId: '4242',
        role: Role.MEMBER,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      mockPrisma.project.create.mockResolvedValueOnce({
        id: 'p-primary',
        slug: 'primaryuser-1234',
        ownerId: 'u-primary',
      });
      mockPrisma.apiKey.create.mockResolvedValueOnce({ id: 'k-1' });

      const res = await service.handleGithubCallback('code-1', state, browserNonce);

      expect(mockPrisma.user.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            email: 'primary@example.com',
            role: Role.MEMBER,
          }),
        }),
      );
      expect(res.user.email).toBe('primary@example.com');
    });

    it('uses another verified email when primary email is unverified', async () => {
      const { state, browserNonce } = await service.initiateGithubOAuth();

      mockGithubFetch({
        profile: {
          id: 4343,
          login: 'secondaryuser',
          name: 'Secondary User',
          avatar_url: null,
          email: null,
        },
        emails: [
          { email: 'primary-unverified@example.com', primary: true, verified: false },
          { email: 'Verified.Backup@Example.com', primary: false, verified: true },
        ],
      });

      mockPrisma.user.findUnique.mockResolvedValue(null);
      mockPrisma.project.findUnique.mockResolvedValueOnce(null);
      mockPrisma.user.create.mockResolvedValueOnce({
        id: 'u-secondary',
        email: 'verified.backup@example.com',
        name: 'Secondary User',
        githubId: '4343',
        role: Role.MEMBER,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      mockPrisma.project.create.mockResolvedValueOnce({
        id: 'p-sec',
        slug: 'secondaryuser-1234',
        ownerId: 'u-secondary',
      });
      mockPrisma.apiKey.create.mockResolvedValueOnce({ id: 'k-1' });

      const res = await service.handleGithubCallback('code-2', state, browserNonce);

      expect(mockPrisma.user.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            email: 'verified.backup@example.com',
          }),
        }),
      );
      expect(res.user.email).toBe('verified.backup@example.com');
    });

    it('rejects login without creating a fabricated account when no verified email exists', async () => {
      const { state, browserNonce } = await service.initiateGithubOAuth();

      mockGithubFetch({
        profile: {
          id: 4444,
          login: 'noverified',
          name: 'No Verified',
          avatar_url: null,
          email: null,
        },
        emails: [
          { email: 'unverified@example.com', primary: true, verified: false },
        ],
      });

      await expect(
        service.handleGithubCallback('code-3', state, browserNonce),
      ).rejects.toMatchObject({
        oauthErrorCode: 'no_verified_email',
      });

      expect(mockPrisma.user.findUnique).not.toHaveBeenCalled();
      expect(mockPrisma.user.create).not.toHaveBeenCalled();
    });

    it('classifies /user/emails non-OK HTTP responses and network failures as oauth_failed rather than no_verified_email', async () => {
      // Non-OK HTTP status (e.g., 503) from /user/emails
      const first = await service.initiateGithubOAuth();
      mockGithubFetch({
        profile: {
          id: 4445,
          login: 'emailhttpfail',
          name: 'Email HTTP Fail',
          avatar_url: null,
          email: null,
        },
        emailsOk: false,
      });

      await expect(
        service.handleGithubCallback('code-3b', first.state, first.browserNonce),
      ).rejects.toMatchObject({
        oauthErrorCode: 'oauth_failed',
      });

      // Network error / timeout when calling /user/emails
      const second = await service.initiateGithubOAuth();
      global.fetch = vi.fn().mockImplementation((url: string) => {
        if (url === 'https://github.com/login/oauth/access_token') {
          return Promise.resolve({
            ok: true,
            json: async () => ({ access_token: 'gho_ephemeral_token' }),
          });
        }
        if (url === 'https://api.github.com/user') {
          return Promise.resolve({
            ok: true,
            json: async () => ({
              id: 4446,
              login: 'emailnetfail',
              name: 'Email Net Fail',
              avatar_url: null,
              email: null,
            }),
          });
        }
        if (url === 'https://api.github.com/user/emails') {
          return Promise.reject(new Error('ETIMEDOUT'));
        }
        return Promise.reject(new Error(`Unexpected URL: ${url}`));
      });

      const err = await service
        .handleGithubCallback('code-3c', second.state, second.browserNonce)
        .catch((e) => e);
      expect(err).toBeInstanceOf(GithubOAuthException);
      expect(err.oauthErrorCode).toBe('oauth_failed');
      expect(mockPrisma.user.create).not.toHaveBeenCalled();
    });

    it('identifies existing GitHub user by githubId and preserves their existing role', async () => {
      const { state, browserNonce } = await service.initiateGithubOAuth();

      mockGithubFetch({
        profile: {
          id: 5555,
          login: 'existinggh',
          name: 'Existing GH',
          avatar_url: 'https://avatars.githubusercontent.com/u/5555',
          email: 'new-gh-email@example.com',
        },
      });

      const existingUser = {
        id: 'u-existing',
        email: 'original@example.com',
        name: 'Existing GH',
        githubId: '5555',
        avatarUrl: 'https://old-avatar.example.com/a.png',
        role: Role.ADMIN,
        projects: [{ id: 'proj-existing', slug: 'existing', ownerId: 'u-existing' }],
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      mockPrisma.user.findUnique.mockResolvedValueOnce(existingUser);
      mockPrisma.user.update.mockResolvedValueOnce({
        ...existingUser,
        avatarUrl: 'https://avatars.githubusercontent.com/u/5555',
      });

      const res = await service.handleGithubCallback('code-4', state, browserNonce);

      expect(mockPrisma.user.findUnique).toHaveBeenCalledTimes(1);
      expect(mockPrisma.user.findUnique).toHaveBeenCalledWith({
        where: { githubId: '5555' },
        include: { projects: { orderBy: { createdAt: 'asc' } } },
      });
      expect(mockPrisma.user.update).toHaveBeenCalledWith({
        where: { id: 'u-existing' },
        data: {
          avatarUrl: 'https://avatars.githubusercontent.com/u/5555',
          name: 'Existing GH',
        },
        include: { projects: { orderBy: { createdAt: 'asc' } } },
      });
      expect(mockPrisma.user.create).not.toHaveBeenCalled();
      expect(res.user.role).toBe(Role.ADMIN);
      expect(res.project.id).toBe('proj-existing');
    });

    it('creates new GitHub user with Role.MEMBER and provisions project + API key atomically', async () => {
      const { state, browserNonce } = await service.initiateGithubOAuth();

      mockGithubFetch({
        profile: {
          id: 6666,
          login: 'newbie',
          name: 'New User',
          avatar_url: 'https://avatars.githubusercontent.com/u/6666',
          email: 'newbie@example.com',
        },
      });

      mockPrisma.user.findUnique.mockResolvedValue(null);
      mockPrisma.project.findUnique.mockResolvedValueOnce(null);
      mockPrisma.user.create.mockResolvedValueOnce({
        id: 'u-newbie',
        email: 'newbie@example.com',
        name: 'New User',
        githubId: '6666',
        avatarUrl: 'https://avatars.githubusercontent.com/u/6666',
        role: Role.MEMBER,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      mockPrisma.project.create.mockResolvedValueOnce({
        id: 'p-newbie',
        name: "New User's Project",
        slug: 'newbie-1234',
        ownerId: 'u-newbie',
      });
      mockPrisma.apiKey.create.mockResolvedValueOnce({ id: 'k-newbie' });

      const res = await service.handleGithubCallback('code-5', state, browserNonce);

      expect(mockPrisma.$transaction).toHaveBeenCalledTimes(1);
      expect(mockPrisma.user.create).toHaveBeenCalledWith({
        data: {
          email: 'newbie@example.com',
          name: 'New User',
          githubId: '6666',
          avatarUrl: 'https://avatars.githubusercontent.com/u/6666',
          role: Role.MEMBER,
        },
      });
      expect(res.user.role).toBe(Role.MEMBER);
      expect(res.project.id).toBe('p-newbie');
    });

    it('rejects silent account linking on email match when ownership is ambiguous or conflicting', async () => {
      // Case 1: Existing email/password user (githubId null, passwordHash present)
      const first = await service.initiateGithubOAuth();
      mockGithubFetch({
        profile: {
          id: 7777,
          login: 'conflictuser',
          name: 'Conflict User',
          avatar_url: null,
          email: 'alice@example.com',
        },
      });
      mockPrisma.user.findUnique
        .mockResolvedValueOnce(null) // by githubId
        .mockResolvedValueOnce({
          id: 'u-password-owner',
          email: 'alice@example.com',
          passwordHash: '$2a$10$hash',
          githubId: null,
          projects: [],
        });

      await expect(
        service.handleGithubCallback('code-6', first.state, first.browserNonce),
      ).rejects.toThrow(ConflictException);
      expect(mockPrisma.user.update).not.toHaveBeenCalled();

      // Case 2: Existing user with matching email already linked to a different githubId
      const second = await service.initiateGithubOAuth();
      mockPrisma.user.findUnique
        .mockResolvedValueOnce(null) // by githubId
        .mockResolvedValueOnce({
          id: 'u-other-gh',
          email: 'alice@example.com',
          passwordHash: null,
          githubId: 'other-gh-999',
          projects: [],
        });

      await expect(
        service.handleGithubCallback('code-7', second.state, second.browserNonce),
      ).rejects.toThrow(ConflictException);
      expect(mockPrisma.user.update).not.toHaveBeenCalled();

      // Case 3: Concurrent Prisma P2002 unique constraint violation
      const third = await service.initiateGithubOAuth();
      mockPrisma.user.findUnique.mockResolvedValue(null);
      mockPrisma.user.create.mockRejectedValueOnce({ code: 'P2002' });

      await expect(
        service.handleGithubCallback('code-8', third.state, third.browserNonce),
      ).rejects.toThrow(ConflictException);
    });

    it('prevents linking a GitHub account already linked to another user via PAT link endpoint', async () => {
      global.fetch = vi.fn().mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          id: 8888,
          login: 'takengh',
          avatar_url: 'https://avatars.githubusercontent.com/u/8888',
        }),
      });

      mockPrisma.user.findUnique.mockResolvedValueOnce({
        id: 'other-user-id',
        githubId: '8888',
      });

      await expect(
        service.linkGithubTokenToUser('current-user-id', 'ghp_valid_token'),
      ).rejects.toThrow(ConflictException);
      expect(mockPrisma.user.update).not.toHaveBeenCalled();
    });
  });

  describe('Production Secret Validation', () => {
    it('fails fast when AuthService initializes in production with missing or dev-fallback JWT_SECRET', () => {
      const missingSecretConfig = {
        get: vi.fn((key: string) => {
          if (key === 'NODE_ENV') return 'production';
          if (key === 'COOKIE_SECRET')
            return 'prod-cookie-secret-0123456789abcdef0123456789abcdef';
          if (key === 'FRONTEND_URL') return 'https://app.tracepulse.io';
          return undefined;
        }),
      };

      expect(
        () =>
          new AuthService(
            mockPrisma as any,
            missingSecretConfig as any,
            mockRedis as any,
          ),
      ).toThrow(/JWT_SECRET/);

      const devFallbackConfig = {
        get: vi.fn((key: string) => {
          if (key === 'NODE_ENV') return 'production';
          if (key === 'JWT_SECRET')
            return 'tracepulse-native-jwt-session-secret-key-2025';
          if (key === 'COOKIE_SECRET')
            return 'prod-cookie-secret-0123456789abcdef0123456789abcdef';
          if (key === 'FRONTEND_URL') return 'https://app.tracepulse.io';
          return undefined;
        }),
      };

      expect(
        () =>
          new AuthService(
            mockPrisma as any,
            devFallbackConfig as any,
            mockRedis as any,
          ),
      ).toThrow(/JWT_SECRET/);
    });
  });
});
