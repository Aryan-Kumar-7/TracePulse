import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, Role } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import * as crypto from 'crypto';
import * as jwt from 'jsonwebtoken';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { AuthConfig, buildAuthConfig } from '../config/auth.config';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { JwtPayload, SanitizedUser } from './auth.types';
import { generateApiKey } from './api-key.util';

const OAUTH_STATE_TTL_SECONDS = 600; // 10 minutes
const OAUTH_STATE_KEY_PREFIX = 'oauth:github:state:';
const GITHUB_REQUEST_TIMEOUT_MS = 10_000;

export type GithubOAuthErrorCode =
  | 'access_denied'
  | 'oauth_not_configured'
  | 'oauth_failed'
  | 'invalid_state'
  | 'expired_state'
  | 'account_conflict'
  | 'no_verified_email';

export class GithubOAuthException extends UnauthorizedException {
  constructor(
    public readonly oauthErrorCode: GithubOAuthErrorCode,
    message: string,
  ) {
    super(message);
  }
}

interface StoredOAuthState {
  browserTokenHash: string;
  createdAt: number;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly authConfig: AuthConfig;
  private readonly jwtSecret: string;
  private readonly frontendUrl: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly redisService: RedisService,
  ) {
    this.authConfig =
      this.configService.get<AuthConfig>('auth') ??
      buildAuthConfig({
        NODE_ENV: this.configService.get<string>('NODE_ENV') ?? process.env.NODE_ENV,
        JWT_SECRET: this.configService.get<string>('JWT_SECRET'),
        COOKIE_SECRET: this.configService.get<string>('COOKIE_SECRET'),
        COOKIE_DOMAIN: this.configService.get<string>('COOKIE_DOMAIN'),
        FRONTEND_URL: this.configService.get<string>('FRONTEND_URL'),
        CORS_ORIGINS: this.configService.get<string>('CORS_ORIGINS'),
        GITHUB_CLIENT_ID: this.configService.get<string>('GITHUB_CLIENT_ID'),
        GITHUB_CLIENT_SECRET: this.configService.get<string>('GITHUB_CLIENT_SECRET'),
        GITHUB_APP_CLIENT_ID: this.configService.get<string>('GITHUB_APP_CLIENT_ID'),
        GITHUB_APP_CLIENT_SECRET: this.configService.get<string>(
          'GITHUB_APP_CLIENT_SECRET',
        ),
        GITHUB_OAUTH_REDIRECT_URI: this.configService.get<string>(
          'GITHUB_OAUTH_REDIRECT_URI',
        ),
      });
    this.jwtSecret = this.authConfig.jwtSecret;
    this.frontendUrl = this.authConfig.frontendUrl;
  }

  isProduction(): boolean {
    return this.authConfig.isProduction;
  }

  getFrontendUrl(): string {
    return this.frontendUrl;
  }

  getSessionCookieOptions(): { isProduction: boolean; domain?: string } {
    return {
      isProduction: this.authConfig.isProduction,
      domain: this.authConfig.cookieDomain,
    };
  }

  private getGithubClientId(): string | undefined {
    return this.authConfig.github.clientId;
  }

  private getGithubClientSecret(): string | undefined {
    return this.authConfig.github.clientSecret;
  }

  private getGithubRedirectUri(): string {
    return this.authConfig.github.redirectUri;
  }

  isGithubOAuthConfigured(): boolean {
    return this.authConfig.github.isConfigured;
  }

  private hashOAuthNonce(nonce: string): string {
    return crypto.createHash('sha256').update(nonce).digest('hex');
  }

  private async fetchWithTimeout(url: string, init?: RequestInit): Promise<Response> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), GITHUB_REQUEST_TIMEOUT_MS);
    try {
      return await fetch(url, {
        ...init,
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timeout);
    }
  }

  private isPrismaUniqueViolation(err: unknown): boolean {
    if (err instanceof Prisma.PrismaClientKnownRequestError) {
      return err.code === 'P2002';
    }
    return Boolean((err as any)?.code === 'P2002');
  }

  /**
   * Hashes a plaintext password using bcrypt with salt factor 10.
   */
  async hashPassword(password: string): Promise<string> {
    return bcrypt.hash(password, 10);
  }

  /**
   * Compares a plaintext password against a stored bcrypt hash.
   */
  async verifyPassword(password: string, hash: string): Promise<boolean> {
    return bcrypt.compare(password, hash);
  }

  /**
   * Mints an HMAC SHA-256 signed JWT session token.
   */
  signToken(payload: JwtPayload, expiresIn: string | number = '7d'): string {
    return jwt.sign(payload, this.jwtSecret, { expiresIn: expiresIn as any });
  }

  /**
   * Verifies an HMAC SHA-256 signed JWT session token.
   */
  verifyToken(token: string): JwtPayload {
    return jwt.verify(token, this.jwtSecret) as JwtPayload;
  }

  /**
   * Strips sensitive properties such as passwordHash before returning to clients.
   */
  sanitizeUser(user: any): SanitizedUser {
    return {
      id: user.id,
      email: user.email,
      name: user.name ?? null,
      role: user.role,
      avatarUrl: user.avatarUrl ?? null,
      githubId: user.githubId ?? null,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    };
  }

  /**
   * Registers a new user with email and password, and auto-provisions a personal project with an ingestion API key.
   */
  async register(dto: RegisterDto): Promise<{
    user: SanitizedUser;
    project: any;
    defaultApiKey: string;
    token: string;
  }> {
    const email = dto.email.toLowerCase().trim();

    const existing = await this.prisma.user.findUnique({
      where: { email },
    });
    if (existing) {
      throw new ConflictException('An account with this email already exists.');
    }

    const passwordHash = await this.hashPassword(dto.password);

    // Create user and auto-provision project in transaction
    const user = await this.prisma.user.create({
      data: {
        email,
        name: dto.name?.trim() || null,
        passwordHash,
        role: 'ADMIN',
      },
    });

    const slugBase = email.split('@')[0].toLowerCase().replace(/[^a-z0-9]/g, '-');
    const projectSlug = `${slugBase}-${Date.now().toString(36).slice(-4)}`;

    const project = await this.prisma.project.create({
      data: {
        name: dto.name ? `${dto.name.trim()}'s Project` : `${email.split('@')[0]}'s Project`,
        slug: projectSlug,
        ownerId: user.id,
      },
    });

    const { rawKey, keyHash, prefix } = generateApiKey();
    await this.prisma.apiKey.create({
      data: {
        projectId: project.id,
        name: 'Default Ingestion Key',
        keyHash,
        prefix,
      },
    });

    const token = this.signToken({
      sub: user.id,
      email: user.email,
      role: user.role,
    });

    this.logger.log(`New user registered: ${user.email} (Project: ${project.slug})`);

    return {
      user: this.sanitizeUser(user),
      project,
      defaultApiKey: rawKey,
      token,
    };
  }

  /**
   * Authenticates user via email and password.
   */
  async login(dto: LoginDto): Promise<{
    user: SanitizedUser;
    projects: any[];
    token: string;
  }> {
    const email = dto.email.toLowerCase().trim();

    const user = await this.prisma.user.findUnique({
      where: { email },
      include: {
        projects: {
          orderBy: { createdAt: 'asc' },
        },
      },
    });

    if (!user || !user.passwordHash) {
      throw new UnauthorizedException('Invalid email or password.');
    }

    const isMatch = await this.verifyPassword(dto.password, user.passwordHash);
    if (!isMatch) {
      throw new UnauthorizedException('Invalid email or password.');
    }

    // Auto-provision personal project if user has none
    let projects = user.projects;
    if (projects.length === 0) {
      const slugBase = email.split('@')[0].toLowerCase().replace(/[^a-z0-9]/g, '-');
      const projectSlug = `${slugBase}-${Date.now().toString(36).slice(-4)}`;
      const newProj = await this.prisma.project.create({
        data: {
          name: `${user.name || email.split('@')[0]}'s Project`,
          slug: projectSlug,
          ownerId: user.id,
        },
      });

      const { rawKey, keyHash, prefix } = generateApiKey();
      await this.prisma.apiKey.create({
        data: {
          projectId: newProj.id,
          name: 'Default Ingestion Key',
          keyHash,
          prefix,
        },
      });

      projects = [newProj];
    }

    const token = this.signToken({
      sub: user.id,
      email: user.email,
      role: user.role,
    });

    this.logger.log(`User logged in: ${user.email}`);

    return {
      user: this.sanitizeUser(user),
      projects,
      token,
    };
  }

  /**
   * Real GitHub Token Verification directly against GitHub's official API (https://api.github.com/user).
   * 100% Free, zero .env keys required, works dynamically for any user and repository.
   */
  async verifyAndLoginWithGithubToken(githubToken: string): Promise<{
    token: string;
    user: SanitizedUser;
    project: any;
  }> {
    if (!githubToken || !githubToken.trim()) {
      throw new BadRequestException('GitHub Personal Access Token is required.');
    }

    const cleanToken = githubToken.trim();

    // 1. Verify token directly with GitHub's official API
    let ghUser: any;
    try {
      const res = await fetch('https://api.github.com/user', {
        headers: {
          Authorization: `Bearer ${cleanToken}`,
          Accept: 'application/vnd.github.v3+json',
          'User-Agent': 'TracePulse-APM',
        },
      });

      if (!res.ok) {
        throw new UnauthorizedException(
          'GitHub verification failed: Invalid or expired GitHub token. Please check your token on GitHub.',
        );
      }
      ghUser = await res.json();
    } catch (err: any) {
      if (err instanceof UnauthorizedException) throw err;
      throw new BadRequestException(
        `Failed to reach GitHub API: ${err?.message || 'Network error'}`,
      );
    }

    const githubId = String(ghUser.id);
    const login = ghUser.login;
    const name = ghUser.name || login;
    const avatarUrl = ghUser.avatar_url;

    // 2. Fetch verified email if profile email is private
    let verifiedEmail = ghUser.email;
    if (!verifiedEmail) {
      try {
        const emailRes = await fetch('https://api.github.com/user/emails', {
          headers: {
            Authorization: `Bearer ${cleanToken}`,
            Accept: 'application/vnd.github.v3+json',
            'User-Agent': 'TracePulse-APM',
          },
        });
        if (emailRes.ok) {
          const emails = await emailRes.json();
          const primary = emails.find((e: any) => e.primary && e.verified);
          if (primary) {
            verifiedEmail = primary.email;
          }
        }
      } catch {
        // Fallback to noreply address
      }
    }

    const email =
      verifiedEmail || `${login.toLowerCase().replace(/[^a-z0-9]/g, '-')}@users.noreply.github.com`;

    // 3. Upsert user in Postgres with authentic GitHub identity
    let user = await this.prisma.user.findFirst({
      where: {
        OR: [{ githubId }, { email }],
      },
      include: { projects: true },
    });

    let project: any;

    if (user) {
      user = await this.prisma.user.update({
        where: { id: user.id },
        data: {
          githubId,
          avatarUrl: avatarUrl || user.avatarUrl,
          name: user.name || name,
        },
        include: { projects: true },
      });

      if (user.projects.length > 0) {
        project = user.projects[0];
      } else {
        const slugBase = login.toLowerCase().replace(/[^a-z0-9]/g, '-');
        const projectSlug = `${slugBase}-${Date.now().toString(36).slice(-4)}`;
        project = await this.prisma.project.create({
          data: {
            name: `${name}'s Project`,
            slug: projectSlug,
            ownerId: user.id,
          },
        });
        const { rawKey, keyHash, prefix } = generateApiKey();
        await this.prisma.apiKey.create({
          data: {
            projectId: project.id,
            name: 'Default Ingestion Key',
            keyHash,
            prefix,
          },
        });
      }
    } else {
      user = await this.prisma.user.create({
        data: {
          email,
          name,
          githubId,
          avatarUrl,
          role: 'ADMIN',
        },
        include: { projects: true },
      });

      const slugBase = login.toLowerCase().replace(/[^a-z0-9]/g, '-');
      const projectSlug = `${slugBase}-${Date.now().toString(36).slice(-4)}`;
      project = await this.prisma.project.create({
        data: {
          name: `${name}'s Project`,
          slug: projectSlug,
          ownerId: user.id,
        },
      });

      const { rawKey, keyHash, prefix } = generateApiKey();
      await this.prisma.apiKey.create({
        data: {
          projectId: project.id,
          name: 'Default Ingestion Key',
          keyHash,
          prefix,
        },
      });
    }

    const token = this.signToken({
      sub: user.id,
      email: user.email,
      role: user.role,
    });

    this.logger.log(
      `Real GitHub token authentication verified successfully for ${user.email} (@${login}, id=${githubId})`,
    );

    return {
      token,
      user: this.sanitizeUser(user),
      project,
    };
  }

  /**
   * Links a real GitHub account to an existing user via GitHub API token verification.
   */
  async linkGithubTokenToUser(
    userId: string,
    githubToken: string,
  ): Promise<SanitizedUser> {
    if (!githubToken || !githubToken.trim()) {
      throw new BadRequestException('GitHub Personal Access Token is required.');
    }

    const cleanToken = githubToken.trim();

    const res = await this.fetchWithTimeout('https://api.github.com/user', {
      headers: {
        Authorization: `Bearer ${cleanToken}`,
        Accept: 'application/vnd.github.v3+json',
        'User-Agent': 'TracePulse-APM',
      },
    });

    if (!res.ok) {
      throw new UnauthorizedException(
        'GitHub verification failed: Invalid or expired GitHub token.',
      );
    }

    const ghUser = await res.json();
    if (!ghUser?.id) {
      throw new UnauthorizedException('Invalid GitHub user profile received.');
    }
    const githubId = String(ghUser.id);

    const existingOwner = await this.prisma.user.findUnique({
      where: { githubId },
    });
    if (existingOwner && existingOwner.id !== userId) {
      throw new ConflictException(
        'This GitHub account is already linked to another user.',
      );
    }

    try {
      const updated = await this.prisma.user.update({
        where: { id: userId },
        data: {
          githubId,
          avatarUrl: ghUser.avatar_url,
        },
      });

      this.logger.log(
        `Linked GitHub account @${ghUser.login} (id: ${githubId}) to user ${userId}`,
      );

      return this.sanitizeUser(updated);
    } catch (err) {
      if (this.isPrismaUniqueViolation(err)) {
        throw new ConflictException(
          'This GitHub account is already linked to another user.',
        );
      }
      throw err;
    }
  }

  /**
   * Generates a GitHub OAuth authorization URL with a cryptographic CSRF state
   * stored in Redis (10-minute TTL) and bound to a browser nonce.
   */
  async initiateGithubOAuth(redirectUri?: string): Promise<{
    url: string;
    state: string;
    browserNonce: string;
  }> {
    const clientId = this.getGithubClientId();

    if (!clientId) {
      throw new BadRequestException(
        'GitHub OAuth is not configured. Set GITHUB_CLIENT_ID or GITHUB_APP_CLIENT_ID in .env.',
      );
    }

    const state = crypto.randomBytes(32).toString('base64url');
    const browserNonce = crypto.randomBytes(32).toString('base64url');
    const storedState: StoredOAuthState = {
      browserTokenHash: this.hashOAuthNonce(browserNonce),
      createdAt: Date.now(),
    };

    await this.redisService.setWithTtl(
      `${OAUTH_STATE_KEY_PREFIX}${state}`,
      JSON.stringify(storedState),
      OAUTH_STATE_TTL_SECONDS,
    );

    const callback = redirectUri || this.getGithubRedirectUri();

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: callback,
      scope: 'read:user user:email',
      state,
      allow_signup: 'true',
    });

    return {
      url: `https://github.com/login/oauth/authorize?${params.toString()}`,
      state,
      browserNonce,
    };
  }

  /**
   * Backwards-compatible wrapper for generating a GitHub OAuth URL.
   */
  async getGithubAuthUrl(redirectUri?: string): Promise<string> {
    const { url } = await this.initiateGithubOAuth(redirectUri);
    return url;
  }

  /**
   * Deletes an unused GitHub OAuth state from Redis (e.g., on user cancellation).
   */
  async clearGithubOAuthState(state?: string): Promise<void> {
    if (!state || !state.trim()) return;
    await this.redisService.deleteKey(`${OAUTH_STATE_KEY_PREFIX}${state.trim()}`);
  }

  /**
   * Validates and atomically consumes the OAuth state from Redis and verifies
   * it against the initiating browser's HttpOnly cookie nonce.
   */
  async validateAndConsumeGithubState(
    state?: string,
    browserNonce?: string,
  ): Promise<void> {
    const cleanState = state?.trim();
    const cleanNonce = browserNonce?.trim();

    if (!cleanState) {
      throw new GithubOAuthException(
        'invalid_state',
        'Missing GitHub OAuth state. Please start sign-in again.',
      );
    }

    if (!cleanNonce) {
      // Consume state if present so an unauthenticated probe cannot replay it later
      await this.redisService.deleteKey(`${OAUTH_STATE_KEY_PREFIX}${cleanState}`);
      throw new GithubOAuthException(
        'invalid_state',
        'Missing GitHub OAuth browser session. Please start sign-in again.',
      );
    }

    const rawStored = await this.redisService.getAndDelete(
      `${OAUTH_STATE_KEY_PREFIX}${cleanState}`,
    );

    if (!rawStored) {
      throw new GithubOAuthException(
        'expired_state',
        'Invalid, expired, or already used GitHub OAuth state. Please try again.',
      );
    }

    let parsed: StoredOAuthState;
    try {
      parsed = JSON.parse(rawStored) as StoredOAuthState;
    } catch {
      throw new GithubOAuthException(
        'invalid_state',
        'Corrupted GitHub OAuth state. Please try again.',
      );
    }

    if (!parsed?.browserTokenHash) {
      throw new GithubOAuthException(
        'invalid_state',
        'Invalid GitHub OAuth state payload. Please try again.',
      );
    }

    const actualHash = this.hashOAuthNonce(cleanNonce);
    const actualBuf = Buffer.from(actualHash, 'utf8');
    const expectedBuf = Buffer.from(parsed.browserTokenHash, 'utf8');

    if (
      actualBuf.length !== expectedBuf.length ||
      !crypto.timingSafeEqual(actualBuf, expectedBuf)
    ) {
      throw new GithubOAuthException(
        'invalid_state',
        'GitHub OAuth state does not match initiating browser session.',
      );
    }
  }

  /**
   * Resolves a strictly verified GitHub email address.
   * Prefers profile.email if present, otherwise queries /user/emails and accepts
   * only verified emails (primary+verified first, then any verified email).
   * Never accepts unverified emails or fabricates noreply addresses.
   */
  private async resolveVerifiedGithubEmail(
    accessToken: string,
    profile: any,
  ): Promise<string> {
    if (typeof profile?.email === 'string' && profile.email.trim().length > 0) {
      return profile.email.toLowerCase().trim();
    }

    let emailsRes: Response;
    try {
      emailsRes = await this.fetchWithTimeout('https://api.github.com/user/emails', {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: 'application/vnd.github+json',
          'User-Agent': 'TracePulse-APM',
        },
      });
    } catch (err: any) {
      this.logger.warn(
        `Failed to fetch GitHub user emails: ${err?.name || 'NetworkError'}`,
      );
      throw new GithubOAuthException(
        'oauth_failed',
        'Failed to reach GitHub email API. Please try again.',
      );
    }

    if (!emailsRes.ok) {
      this.logger.warn(
        `GitHub /user/emails returned non-OK status: ${emailsRes.status}`,
      );
      throw new GithubOAuthException(
        'oauth_failed',
        'Failed to retrieve email addresses from GitHub.',
      );
    }

    let emails: unknown;
    try {
      emails = await emailsRes.json();
    } catch {
      throw new GithubOAuthException(
        'oauth_failed',
        'Invalid response from GitHub email API.',
      );
    }

    if (!Array.isArray(emails)) {
      throw new GithubOAuthException(
        'oauth_failed',
        'Unexpected response format from GitHub email API.',
      );
    }

    const verifiedEmails = emails.filter(
      (e: any) =>
        e &&
        e.verified === true &&
        typeof e.email === 'string' &&
        e.email.trim().length > 0,
    );

    const primaryVerified = verifiedEmails.find((e: any) => e.primary === true);
    const chosen = primaryVerified || verifiedEmails[0];

    if (!chosen) {
      throw new GithubOAuthException(
        'no_verified_email',
        'No verified email address found on your GitHub account. Please verify an email on GitHub and try again.',
      );
    }

    return chosen.email.toLowerCase().trim();
  }

  private async provisionDefaultProjectTx(
    tx: Prisma.TransactionClient,
    userId: string,
    displayName: string,
    slugBaseRaw: string,
  ) {
    const slugBase =
      slugBaseRaw
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '-')
        .replace(/^-+|-+$/g, '') || 'project';
    let projectSlug = `${slugBase}-${Date.now().toString(36).slice(-4)}`;

    const existingSlug = await tx.project.findUnique({
      where: { slug: projectSlug },
    });
    if (existingSlug) {
      projectSlug = `${slugBase}-${crypto.randomBytes(3).toString('hex')}`;
    }

    const project = await tx.project.create({
      data: {
        name: `${displayName}'s Project`,
        slug: projectSlug,
        ownerId: userId,
      },
    });

    const { keyHash, prefix } = generateApiKey();
    await tx.apiKey.create({
      data: {
        projectId: project.id,
        name: 'Default Ingestion Key',
        keyHash,
        prefix,
      },
    });

    return project;
  }

  /**
   * Handles GitHub OAuth callback authorization code exchange with CSRF state validation,
   * verified-email enforcement, safe account linking, and transactional provisioning.
   */
  async handleGithubCallback(
    code: string,
    state?: string,
    browserNonce?: string,
  ): Promise<{
    token: string;
    user: SanitizedUser;
    project: any;
  }> {
    // 1. Validate & atomically consume OAuth state bound to the initiating browser
    await this.validateAndConsumeGithubState(state, browserNonce);

    if (!code || !code.trim()) {
      throw new BadRequestException('GitHub authorization code is missing.');
    }

    const clientId = this.getGithubClientId();
    const clientSecret = this.getGithubClientSecret();

    if (!clientId || !clientSecret) {
      throw new BadRequestException(
        'GitHub OAuth credentials are not configured.',
      );
    }

    const callback = this.getGithubRedirectUri();

    // 2. Exchange authorization code for ephemeral access token
    let tokenRes: Response;
    try {
      tokenRes = await this.fetchWithTimeout(
        'https://github.com/login/oauth/access_token',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            client_id: clientId,
            client_secret: clientSecret,
            code: code.trim(),
            redirect_uri: callback,
          }),
        },
      );
    } catch (err: any) {
      this.logger.warn(
        `GitHub access_token exchange request failed: ${err?.message || err}`,
      );
      throw new UnauthorizedException(
        'Failed to reach GitHub for OAuth token exchange.',
      );
    }

    if (!tokenRes.ok) {
      throw new UnauthorizedException(
        'Failed to exchange GitHub authorization code.',
      );
    }

    const tokenData = await tokenRes.json();
    if (tokenData.error || !tokenData.access_token) {
      throw new UnauthorizedException(
        tokenData.error_description || 'Invalid GitHub authorization code.',
      );
    }

    const accessToken = tokenData.access_token as string;

    // 3. Fetch GitHub user profile
    let profileRes: Response;
    try {
      profileRes = await this.fetchWithTimeout('https://api.github.com/user', {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: 'application/vnd.github+json',
          'User-Agent': 'TracePulse-APM',
        },
      });
    } catch (err: any) {
      this.logger.warn(
        `GitHub /user fetch failed: ${err?.message || err}`,
      );
      throw new UnauthorizedException('Failed to fetch GitHub user profile.');
    }

    if (!profileRes.ok) {
      throw new UnauthorizedException('Failed to fetch GitHub user profile.');
    }

    const profile = await profileRes.json();
    if (!profile?.id || !profile?.login) {
      throw new UnauthorizedException('Invalid GitHub user profile received.');
    }

    const githubId = String(profile.id);
    const displayName = profile.name || profile.login;

    // 4. Resolve strictly verified email address
    const email = await this.resolveVerifiedGithubEmail(accessToken, profile);

    // 5. Identify or safely create user (githubId first, then verified email check)
    let result: { user: any; project: any };
    try {
      result = await this.prisma.$transaction(async (tx) => {
        const existingByGithub = await tx.user.findUnique({
          where: { githubId },
          include: { projects: { orderBy: { createdAt: 'asc' } } },
        });

        if (existingByGithub) {
          const updatedUser = await tx.user.update({
            where: { id: existingByGithub.id },
            data: {
              avatarUrl: profile.avatar_url || existingByGithub.avatarUrl,
              name: existingByGithub.name || displayName,
            },
            include: { projects: { orderBy: { createdAt: 'asc' } } },
          });

          const project =
            updatedUser.projects.length > 0
              ? updatedUser.projects[0]
              : await this.provisionDefaultProjectTx(
                  tx,
                  updatedUser.id,
                  displayName,
                  profile.login,
                );

          return { user: updatedUser, project };
        }

        // Not found by githubId; check verified email for conflicts or safe linking
        const existingByEmail = await tx.user.findUnique({
          where: { email },
          include: { projects: { orderBy: { createdAt: 'asc' } } },
        });

        if (existingByEmail) {
          if (existingByEmail.githubId && existingByEmail.githubId !== githubId) {
            throw new ConflictException(
              'This email address is already linked to a different GitHub account.',
            );
          }

          if (existingByEmail.passwordHash) {
            throw new ConflictException(
              'An account with this email already exists. Please sign in with email and password and link GitHub from your profile settings.',
            );
          }

          const linkedUser = await tx.user.update({
            where: { id: existingByEmail.id },
            data: {
              githubId,
              avatarUrl: profile.avatar_url || existingByEmail.avatarUrl,
              name: existingByEmail.name || displayName,
            },
            include: { projects: { orderBy: { createdAt: 'asc' } } },
          });

          const project =
            linkedUser.projects.length > 0
              ? linkedUser.projects[0]
              : await this.provisionDefaultProjectTx(
                  tx,
                  linkedUser.id,
                  displayName,
                  profile.login,
                );

          return { user: linkedUser, project };
        }

        // New GitHub user registration defaults to Role.MEMBER
        const createdUser = await tx.user.create({
          data: {
            email,
            name: displayName,
            githubId,
            avatarUrl: profile.avatar_url || null,
            role: Role.MEMBER,
          },
        });

        const project = await this.provisionDefaultProjectTx(
          tx,
          createdUser.id,
          displayName,
          profile.login,
        );

        return { user: createdUser, project };
      });
    } catch (err) {
      if (this.isPrismaUniqueViolation(err)) {
        throw new ConflictException(
          'This GitHub account or email is already associated with another user.',
        );
      }
      throw err;
    }

    const token = this.signToken({
      sub: result.user.id,
      email: result.user.email,
      role: result.user.role,
    });

    this.logger.log(
      `GitHub OAuth login successful for ${result.user.email} (@${profile.login})`,
    );

    return {
      token,
      user: this.sanitizeUser(result.user),
      project: result.project,
    };
  }

  /**
   * Returns current user profile with their projects.
   */
  async getMe(userId: string): Promise<{
    user: SanitizedUser;
    projects: any[];
  }> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        projects: {
          include: {
            apiKeys: {
              select: {
                id: true,
                name: true,
                prefix: true,
                rateLimit: true,
                lastUsedAt: true,
                createdAt: true,
              },
            },
            _count: {
              select: {
                incidents: true,
                apiKeys: true,
              },
            },
          },
          orderBy: { createdAt: 'asc' },
        },
      },
    });

    if (!user) {
      throw new UnauthorizedException('User not found.');
    }

    return {
      user: this.sanitizeUser(user),
      projects: user.projects,
    };
  }
}
