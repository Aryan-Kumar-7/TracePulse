import { Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { JwtPayload, SanitizedUser } from './auth.types';
import { TokenService } from './token.service';
import { ProjectProvisioningService } from './project-provisioning.service';
import { PasswordAuthService } from './password-auth.service';
import {
  GithubOAuthErrorCode,
  GithubOAuthException,
  GithubOAuthService,
} from './github-oauth.service';

export type { GithubOAuthErrorCode };
export { GithubOAuthException };

/**
 * Thin facade coordinating `TokenService`, `PasswordAuthService`, and `GithubOAuthService`.
 * Preserves public contracts for `AuthController` and existing integrations.
 */
@Injectable()
export class AuthService {
  private readonly tokenService: TokenService;
  private readonly passwordAuth: PasswordAuthService;
  private readonly githubOAuth: GithubOAuthService;

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly redisService: RedisService,
    @Optional() tokenService?: TokenService,
    @Optional() passwordAuth?: PasswordAuthService,
    @Optional() githubOAuth?: GithubOAuthService,
    @Optional() projectProvisioning?: ProjectProvisioningService,
  ) {
    this.tokenService = tokenService ?? new TokenService(this.configService);
    const provisioning =
      projectProvisioning ?? new ProjectProvisioningService(this.prisma);
    this.passwordAuth =
      passwordAuth ??
      new PasswordAuthService(this.prisma, this.tokenService, provisioning);
    this.githubOAuth =
      githubOAuth ??
      new GithubOAuthService(
        this.prisma,
        this.redisService,
        this.tokenService,
        provisioning,
      );
  }

  isProduction(): boolean {
    return this.tokenService.isProduction();
  }

  getFrontendUrl(): string {
    return this.tokenService.getFrontendUrl();
  }

  getSessionCookieOptions(): { isProduction: boolean; domain?: string } {
    return this.tokenService.getSessionCookieOptions();
  }

  isGithubOAuthConfigured(): boolean {
    return this.githubOAuth.isGithubOAuthConfigured();
  }

  async hashPassword(password: string): Promise<string> {
    return this.passwordAuth.hashPassword(password);
  }

  async verifyPassword(password: string, hash: string): Promise<boolean> {
    return this.passwordAuth.verifyPassword(password, hash);
  }

  signToken(payload: JwtPayload, expiresIn: string | number = '7d'): string {
    return this.tokenService.signToken(payload, expiresIn);
  }

  verifyToken(token: string): JwtPayload {
    return this.tokenService.verifyToken(token);
  }

  sanitizeUser(user: any): SanitizedUser {
    return this.tokenService.sanitizeUser(user);
  }

  async register(dto: RegisterDto) {
    return this.passwordAuth.register(dto);
  }

  async login(dto: LoginDto) {
    return this.passwordAuth.login(dto);
  }

  async verifyAndLoginWithGithubToken(githubToken: string) {
    return this.githubOAuth.verifyAndLoginWithGithubToken(githubToken);
  }

  async linkGithubTokenToUser(userId: string, githubToken: string) {
    return this.githubOAuth.linkGithubTokenToUser(userId, githubToken);
  }

  async initiateGithubOAuth(redirectUri?: string) {
    return this.githubOAuth.initiateGithubOAuth(redirectUri);
  }

  async getGithubAuthUrl(redirectUri?: string): Promise<string> {
    return this.githubOAuth.getGithubAuthUrl(redirectUri);
  }

  async clearGithubOAuthState(state?: string): Promise<void> {
    return this.githubOAuth.clearGithubOAuthState(state);
  }

  async validateAndConsumeGithubState(
    state?: string,
    browserNonce?: string,
  ): Promise<void> {
    return this.githubOAuth.validateAndConsumeGithubState(state, browserNonce);
  }

  async handleGithubCallback(
    code: string,
    state?: string,
    browserNonce?: string,
  ) {
    return this.githubOAuth.handleGithubCallback(code, state, browserNonce);
  }

  async getMe(userId: string) {
    return this.passwordAuth.getMe(userId);
  }
}
