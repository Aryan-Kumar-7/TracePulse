import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Logger,
  Post,
  Query,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { FastifyReply, FastifyRequest } from 'fastify';
import { AuthService, GithubOAuthException } from './auth.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { GithubTokenDto } from './dto/github-token.dto';
import { JwtAuthGuard } from './jwt-auth.guard';
import { RateLimit, RateLimitGuard } from '../common/rate-limit.guard';
import { CurrentUser } from './current-user.decorator';

const OAUTH_STATE_COOKIE_NAME = 'tp_oauth_state';
const OAUTH_STATE_COOKIE_PATH = '/v1/auth/github/callback';
const OAUTH_STATE_MAX_AGE_SECONDS = 600; // 10 minutes

function appendSetCookieHeader(reply: FastifyReply, cookieString: string) {
  const existing =
    typeof (reply as any).getHeader === 'function'
      ? (reply as any).getHeader('Set-Cookie')
      : undefined;
  if (Array.isArray(existing)) {
    reply.header('Set-Cookie', [...existing, cookieString] as any);
  } else if (typeof existing === 'string' && existing.length > 0) {
    reply.header('Set-Cookie', [existing, cookieString] as any);
  } else {
    reply.header('Set-Cookie', cookieString);
  }
}

export interface SessionCookieOptions {
  isProduction?: boolean;
  domain?: string;
}

function normalizeCookieOptions(
  options?: boolean | SessionCookieOptions,
): SessionCookieOptions {
  if (typeof options === 'boolean') {
    return { isProduction: options };
  }
  return options ?? {};
}

export function setSessionCookie(
  reply: FastifyReply,
  token: string,
  options?: boolean | SessionCookieOptions,
) {
  const { isProduction = false, domain } = normalizeCookieOptions(options);
  if (typeof (reply as any).setCookie === 'function') {
    (reply as any).setCookie('tp_session', token, {
      path: '/',
      httpOnly: true,
      secure: isProduction,
      sameSite: 'lax',
      maxAge: 7 * 24 * 3600, // 7 days in seconds
      ...(domain ? { domain } : {}),
    });
  } else {
    appendSetCookieHeader(
      reply,
      `tp_session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${7 * 24 * 3600}${
        domain ? `; Domain=${domain}` : ''
      }${isProduction ? '; Secure' : ''}`,
    );
  }
}

export function clearSessionCookie(
  reply: FastifyReply,
  options?: boolean | SessionCookieOptions,
) {
  const { isProduction = false, domain } = normalizeCookieOptions(options);
  if (typeof (reply as any).clearCookie === 'function') {
    (reply as any).clearCookie('tp_session', {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: isProduction,
      ...(domain ? { domain } : {}),
    });
  } else {
    appendSetCookieHeader(
      reply,
      `tp_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT${
        domain ? `; Domain=${domain}` : ''
      }${isProduction ? '; Secure' : ''}`,
    );
  }
}

export function setOAuthStateCookie(
  reply: FastifyReply,
  browserNonce: string,
  isProduction = false,
) {
  if (typeof (reply as any).setCookie === 'function') {
    (reply as any).setCookie(OAUTH_STATE_COOKIE_NAME, browserNonce, {
      path: OAUTH_STATE_COOKIE_PATH,
      httpOnly: true,
      secure: isProduction,
      sameSite: 'lax',
      maxAge: OAUTH_STATE_MAX_AGE_SECONDS,
    });
  } else {
    appendSetCookieHeader(
      reply,
      `${OAUTH_STATE_COOKIE_NAME}=${encodeURIComponent(browserNonce)}; Path=${OAUTH_STATE_COOKIE_PATH}; HttpOnly; SameSite=Lax; Max-Age=${OAUTH_STATE_MAX_AGE_SECONDS}${
        isProduction ? '; Secure' : ''
      }`,
    );
  }
}

export function clearOAuthStateCookie(
  reply: FastifyReply,
  isProduction = false,
) {
  if (typeof (reply as any).clearCookie === 'function') {
    (reply as any).clearCookie(OAUTH_STATE_COOKIE_NAME, {
      path: OAUTH_STATE_COOKIE_PATH,
      httpOnly: true,
      sameSite: 'lax',
      secure: isProduction,
    });
  } else {
    appendSetCookieHeader(
      reply,
      `${OAUTH_STATE_COOKIE_NAME}=; Path=${OAUTH_STATE_COOKIE_PATH}; HttpOnly; SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT${
        isProduction ? '; Secure' : ''
      }`,
    );
  }
}

export function extractOAuthStateCookie(req: any): string | undefined {
  if (req?.cookies && typeof req.cookies[OAUTH_STATE_COOKIE_NAME] === 'string') {
    return req.cookies[OAUTH_STATE_COOKIE_NAME];
  }

  const rawCookie = req?.headers?.cookie;
  if (typeof rawCookie === 'string' && rawCookie.length > 0) {
    const match = rawCookie.match(/(?:^|;\s*)tp_oauth_state=([^;]+)/);
    if (match) {
      try {
        return decodeURIComponent(match[1]);
      } catch {
        return match[1];
      }
    }
  }

  return undefined;
}

@Controller('v1/auth')
export class AuthController {
  private readonly logger = new Logger(AuthController.name);

  constructor(private readonly authService: AuthService) {}

  /**
   * 1-Click "Sign in with GitHub" OAuth redirect
   * If real GitHub OAuth Client ID is configured, generates CSRF state + browser nonce cookie
   * and redirects to official GitHub.com authorization page.
   * If unconfigured, redirects to /login with a sanitized oauth_not_configured error code.
   */
  @Get('github')
  @UseGuards(RateLimitGuard)
  @RateLimit({ limit: 30, windowSec: 60, keyPrefix: 'auth:github' })
  async githubAuth(@Res() reply: FastifyReply) {
    const frontendUrl = this.authService.getFrontendUrl();
    const isProd = this.authService.isProduction();

    if (!this.authService.isGithubOAuthConfigured()) {
      return reply.redirect(`${frontendUrl}/login?error=oauth_not_configured`, 302);
    }

    try {
      const { url, browserNonce } = await this.authService.initiateGithubOAuth();
      setOAuthStateCookie(reply, browserNonce, isProd);
      return reply.redirect(url, 302);
    } catch (err: any) {
      this.logger.warn(
        `GitHub OAuth initiation failed: ${err?.name || 'Error'}`,
      );
      clearOAuthStateCookie(reply, isProd);
      const errorCode = this.mapOAuthErrorCode(err);
      return reply.redirect(`${frontendUrl}/login?error=${errorCode}`, 302);
    }
  }

  /**
   * Real GitHub Token Verification endpoint.
   * Verifies user credentials directly against GitHub's official API (https://api.github.com/user).
   * 100% Free, zero .env configuration needed.
   */
  @Post('github/token')
  @UseGuards(RateLimitGuard)
  @RateLimit({ limit: 15, windowSec: 60, keyPrefix: 'auth:github-token' })
  @HttpCode(HttpStatus.OK)
  async verifyGithubToken(
    @Body() dto: GithubTokenDto,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const { token: sessionToken, user, project } =
      await this.authService.verifyAndLoginWithGithubToken(dto.token);
    setSessionCookie(reply, sessionToken, this.authService.getSessionCookieOptions());
    return { token: sessionToken, user, project };
  }

  /**
   * Links a verified GitHub identity to an existing authenticated user
   */
  @Post('github/link')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async linkGithubAccount(
    @CurrentUser('id') userId: string,
    @Body() dto: GithubTokenDto,
  ) {
    const user = await this.authService.linkGithubTokenToUser(userId, dto.token);
    return { user, message: 'GitHub account linked successfully.' };
  }

  /**
   * GitHub OAuth 2.0 callback endpoint
   */
  @Get('github/callback')
  async githubCallback(
    @Req() req: FastifyRequest,
    @Query('code') code: string,
    @Query('state') state: string,
    @Query('error') oauthError: string,
    @Res() reply: FastifyReply,
  ) {
    const frontendUrl = this.authService.getFrontendUrl();
    const isProd = this.authService.isProduction();

    clearOAuthStateCookie(reply, isProd);

    if (!this.authService.isGithubOAuthConfigured()) {
      return reply.redirect(`${frontendUrl}/login?error=oauth_not_configured`, 302);
    }

    if (oauthError) {
      try {
        await this.authService.clearGithubOAuthState(state);
      } catch (err: any) {
        this.logger.warn(
          `Failed to clear GitHub OAuth state during cancellation: ${
            err?.name || 'Error'
          }`,
        );
      }
      const errorCode =
        oauthError === 'access_denied' ? 'access_denied' : 'oauth_failed';
      return reply.redirect(`${frontendUrl}/login?error=${errorCode}`, 302);
    }

    const browserNonce = extractOAuthStateCookie(req);

    try {
      const { token } = await this.authService.handleGithubCallback(
        code,
        state,
        browserNonce,
      );
      setSessionCookie(reply, token, this.authService.getSessionCookieOptions());
      return reply.redirect(`${frontendUrl}/?login=success`, 302);
    } catch (err: any) {
      const errorCode = this.mapOAuthErrorCode(err);
      this.logger.warn(
        `GitHub OAuth callback failed (${errorCode}): ${err?.name || 'Error'}`,
      );
      return reply.redirect(`${frontendUrl}/login?error=${errorCode}`, 302);
    }
  }

  private mapOAuthErrorCode(err: unknown): string {
    if (err instanceof GithubOAuthException) {
      return err.oauthErrorCode;
    }
    if (
      typeof (err as any)?.oauthErrorCode === 'string' &&
      (err as any).oauthErrorCode.length > 0
    ) {
      return (err as any).oauthErrorCode;
    }
    if (err instanceof ConflictException) {
      return 'account_conflict';
    }
    if (err instanceof UnauthorizedException) {
      const msg = String(err.message || '').toLowerCase();
      if (msg.includes('expired') || msg.includes('already used')) {
        return 'expired_state';
      }
      if (msg.includes('state') || msg.includes('browser session')) {
        return 'invalid_state';
      }
      if (msg.includes('no verified email')) {
        return 'no_verified_email';
      }
      return 'oauth_failed';
    }
    if (err instanceof BadRequestException) {
      const msg = String(err.message || '').toLowerCase();
      if (msg.includes('not configured')) {
        return 'oauth_not_configured';
      }
      return 'oauth_failed';
    }
    return 'oauth_failed';
  }

  /**
   * Register with email and password
   */
  @Post('register')
  @UseGuards(RateLimitGuard)
  @RateLimit({ limit: 10, windowSec: 60, keyPrefix: 'auth:register' })
  @HttpCode(HttpStatus.CREATED)
  async register(
    @Body() dto: RegisterDto,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const result = await this.authService.register(dto);
    setSessionCookie(reply, result.token, this.authService.getSessionCookieOptions());
    return {
      user: result.user,
      project: result.project,
      defaultApiKey: result.defaultApiKey,
      token: result.token,
    };
  }

  /**
   * Log in with email and password
   */
  @Post('login')
  @UseGuards(RateLimitGuard)
  @RateLimit({ limit: 15, windowSec: 60, keyPrefix: 'auth:login' })
  @HttpCode(HttpStatus.OK)
  async login(
    @Body() dto: LoginDto,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const result = await this.authService.login(dto);
    setSessionCookie(reply, result.token, this.authService.getSessionCookieOptions());
    return {
      user: result.user,
      projects: result.projects,
      token: result.token,
    };
  }

  /**
   * Clears the HTTP-only session cookie
   */
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  async logout(@Res({ passthrough: true }) reply: FastifyReply) {
    clearSessionCookie(reply, this.authService.getSessionCookieOptions());
    return {
      success: true,
      message: 'Successfully logged out.',
    };
  }

  /**
   * Returns current authenticated user and their projects
   */
  @Get('me')
  @UseGuards(JwtAuthGuard)
  async me(@CurrentUser() user: any) {
    return this.authService.getMe(user.id);
  }
}
