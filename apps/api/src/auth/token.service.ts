import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as jwt from 'jsonwebtoken';
import { AuthConfig, buildAuthConfig } from '../config/auth.config';
import { JwtPayload, SanitizedUser } from './auth.types';

/**
 * Focused token, session-cookie configuration, and user-sanitization service.
 */
@Injectable()
export class TokenService {
  private readonly authConfig: AuthConfig;

  constructor(private readonly configService: ConfigService) {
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
  }

  getAuthConfig(): AuthConfig {
    return this.authConfig;
  }

  isProduction(): boolean {
    return this.authConfig.isProduction;
  }

  getFrontendUrl(): string {
    return this.authConfig.frontendUrl;
  }

  getSessionCookieOptions(): { isProduction: boolean; domain?: string } {
    return {
      isProduction: this.authConfig.isProduction,
      domain: this.authConfig.cookieDomain,
    };
  }

  /**
   * Mints an HMAC SHA-256 signed JWT session token.
   */
  signToken(payload: JwtPayload, expiresIn: string | number = '7d'): string {
    return jwt.sign(payload, this.authConfig.jwtSecret, {
      expiresIn: expiresIn as any,
    });
  }

  /**
   * Verifies an HMAC SHA-256 signed JWT session token.
   */
  verifyToken(token: string): JwtPayload {
    return jwt.verify(token, this.authConfig.jwtSecret, {
      algorithms: ['HS256'],
    }) as JwtPayload;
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
}
