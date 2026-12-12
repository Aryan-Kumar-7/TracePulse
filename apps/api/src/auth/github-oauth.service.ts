import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import * as crypto from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { SanitizedUser } from './auth.types';
import { TokenService } from './token.service';
import { ProjectProvisioningService } from './project-provisioning.service';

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

/**
 * Handles GitHub OAuth 2.0 CSRF state management, code exchange,
 * verified-email resolution, PAT sign-in, and account linking.
 */
@Injectable()
export class GithubOAuthService {
  private readonly logger = new Logger(GithubOAuthService.name);
  private readonly projectProvisioning: ProjectProvisioningService;

  constructor(
    private readonly prisma: PrismaService,
    private readonly redisService: RedisService,
    private readonly tokenService: TokenService,
    @Optional() projectProvisioning?: ProjectProvisioningService,
  ) {
    this.projectProvisioning =
      projectProvisioning ?? new ProjectProvisioningService(this.prisma);
  }

  private getGithubClientId(): string | undefined {
    return this.tokenService.getAuthConfig().github.clientId;
  }

  private getGithubClientSecret(): string | undefined {
    return this.tokenService.getAuthConfig().github.clientSecret;
  }

  private getGithubRedirectUri(): string {
    return this.tokenService.getAuthConfig().github.redirectUri;
  }

  isGithubOAuthConfigured(): boolean {
    return this.tokenService.getAuthConfig().github.isConfigured;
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

  private async fetchGithubUserProfile(token: string): Promise<any> {
    const res = await this.fetchWithTimeout('https://api.github.com/user', {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github.v3+json',
        'User-Agent': 'TracePulse-APM',
      },
    });
    if (!res.ok) {
      throw new UnauthorizedException(
        'GitHub verification failed: Invalid or expired GitHub token.',
      );
    }
    return res.json();
  }

  /**
   * Real GitHub Token Verification directly against GitHub's official API.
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

    let ghUser: any;
    try {
      ghUser = await this.fetchGithubUserProfile(cleanToken);
    } catch (err: any) {
      if (err instanceof UnauthorizedException) {
        throw new UnauthorizedException(
          'GitHub verification failed: Invalid or expired GitHub token. Please check your token on GitHub.',
        );
      }
      throw new BadRequestException(
        `Failed to reach GitHub API: ${err?.message || 'Network error'}`,
      );
    }

    const githubId = String(ghUser.id);
    const login = ghUser.login;
    const name = ghUser.name || login;
    const avatarUrl = ghUser.avatar_url;

    let verifiedEmail = ghUser.email;
    if (!verifiedEmail) {
      try {
        const emailRes = await this.fetchWithTimeout(
          'https://api.github.com/user/emails',
          {
            headers: {
              Authorization: `Bearer ${cleanToken}`,
              Accept: 'application/vnd.github.v3+json',
              'User-Agent': 'TracePulse-APM',
            },
          },
        );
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
      verifiedEmail ||
      `${login.toLowerCase().replace(/[^a-z0-9]/g, '-')}@users.noreply.github.com`;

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
        const provisioned = await this.projectProvisioning.provisionDefaultProject(
          user.id,
          name,
          login,
        );
        project = provisioned.project;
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

      const provisioned = await this.projectProvisioning.provisionDefaultProject(
        user.id,
        name,
        login,
      );
      project = provisioned.project;
    }

    const token = this.tokenService.signToken({
      sub: user.id,
      email: user.email,
      role: user.role,
    });

    this.logger.log(
      `Real GitHub token authentication verified successfully for ${user.email} (@${login}, id=${githubId})`,
    );

    return {
      token,
      user: this.tokenService.sanitizeUser(user),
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

    const ghUser = await this.fetchGithubUserProfile(cleanToken);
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

      return this.tokenService.sanitizeUser(updated);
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

  async getGithubAuthUrl(redirectUri?: string): Promise<string> {
    const { url } = await this.initiateGithubOAuth(redirectUri);
    return url;
  }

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
    const email = await this.resolveVerifiedGithubEmail(accessToken, profile);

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
              : (
                  await this.projectProvisioning.provisionDefaultProject(
                    updatedUser.id,
                    displayName,
                    profile.login,
                    tx,
                  )
                ).project;

          return { user: updatedUser, project };
        }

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
              : (
                  await this.projectProvisioning.provisionDefaultProject(
                    linkedUser.id,
                    displayName,
                    profile.login,
                    tx,
                  )
                ).project;

          return { user: linkedUser, project };
        }

        const createdUser = await tx.user.create({
          data: {
            email,
            name: displayName,
            githubId,
            avatarUrl: profile.avatar_url || null,
            role: Role.MEMBER,
          },
        });

        const { project } =
          await this.projectProvisioning.provisionDefaultProject(
            createdUser.id,
            displayName,
            profile.login,
            tx,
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

    const token = this.tokenService.signToken({
      sub: result.user.id,
      email: result.user.email,
      role: result.user.role,
    });

    this.logger.log(
      `GitHub OAuth login successful for ${result.user.email} (@${profile.login})`,
    );

    return {
      token,
      user: this.tokenService.sanitizeUser(result.user),
      project: result.project,
    };
  }
}
