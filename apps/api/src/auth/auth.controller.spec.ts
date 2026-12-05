import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  BadRequestException,
  ConflictException,
  UnauthorizedException,
} from '@nestjs/common';
import { AuthService, GithubOAuthException } from './auth.service';
import {
  AuthController,
  clearOAuthStateCookie,
  clearSessionCookie,
  setOAuthStateCookie,
  setSessionCookie,
} from './auth.controller';

function createMockReply() {
  const headers: Record<string, any> = {};
  const cookiesSet: Array<{ name: string; value: string; options: any }> = [];
  const cookiesCleared: Array<{ name: string; options: any }> = [];
  let redirected: { url: string; status: number } | null = null;

  const reply: any = {
    setCookie: vi.fn((name: string, value: string, options: any) => {
      cookiesSet.push({ name, value, options });
      return reply;
    }),
    clearCookie: vi.fn((name: string, options: any) => {
      cookiesCleared.push({ name, options });
      return reply;
    }),
    header: vi.fn((key: string, val: any) => {
      headers[key] = val;
      return reply;
    }),
    getHeader: vi.fn((key: string) => headers[key]),
    redirect: vi.fn((url: string, status: number) => {
      redirected = { url, status };
      return reply;
    }),
    _cookiesSet: cookiesSet,
    _cookiesCleared: cookiesCleared,
    _getRedirect: () => redirected,
  };

  return reply;
}

describe('AuthController - GitHub OAuth', () => {
  let controller: AuthController;
  let mockAuthService: any;

  beforeEach(() => {
    mockAuthService = {
      getFrontendUrl: vi.fn(() => 'http://localhost:3000'),
      isProduction: vi.fn(() => false),
      getSessionCookieOptions: vi.fn(() => ({ isProduction: false })),
      isGithubOAuthConfigured: vi.fn(() => true),
      initiateGithubOAuth: vi.fn(),
      clearGithubOAuthState: vi.fn(),
      handleGithubCallback: vi.fn(),
      login: vi.fn(),
      register: vi.fn(),
    };

    controller = new AuthController(mockAuthService);
  });

  it('sets HttpOnly SameSite=Lax tp_oauth_state cookie and redirects to GitHub on /github', async () => {
    mockAuthService.initiateGithubOAuth.mockResolvedValueOnce({
      url: 'https://github.com/login/oauth/authorize?client_id=abc&state=state-123',
      state: 'state-123',
      browserNonce: 'nonce-xyz',
    });

    const reply = createMockReply();
    await controller.githubAuth(reply);

    expect(reply.setCookie).toHaveBeenCalledWith('tp_oauth_state', 'nonce-xyz', {
      path: '/v1/auth/github/callback',
      httpOnly: true,
      secure: false,
      sameSite: 'lax',
      maxAge: 600,
    });
    expect(reply.redirect).toHaveBeenCalledWith(
      'https://github.com/login/oauth/authorize?client_id=abc&state=state-123',
      302,
    );
  });

  it('validates cookie + state, sets tp_session, clears tp_oauth_state, and redirects to dashboard on callback success', async () => {
    mockAuthService.handleGithubCallback.mockResolvedValueOnce({
      token: 'jwt-session-token',
    });

    const req: any = {
      cookies: { tp_oauth_state: 'nonce-xyz' },
      headers: {},
    };
    const reply = createMockReply();

    await controller.githubCallback(req, 'oauth-code', 'state-123', '', reply);

    expect(reply.clearCookie).toHaveBeenCalledWith('tp_oauth_state', {
      path: '/v1/auth/github/callback',
      httpOnly: true,
      sameSite: 'lax',
      secure: false,
    });
    expect(mockAuthService.handleGithubCallback).toHaveBeenCalledWith(
      'oauth-code',
      'state-123',
      'nonce-xyz',
    );
    expect(reply.setCookie).toHaveBeenCalledWith('tp_session', 'jwt-session-token', {
      path: '/',
      httpOnly: true,
      secure: false,
      sameSite: 'lax',
      maxAge: 7 * 24 * 3600,
    });
    expect(reply.redirect).toHaveBeenCalledWith(
      'http://localhost:3000/?login=success',
      302,
    );
  });

  it('extracts tp_oauth_state from raw Cookie header when parsed cookies are absent', async () => {
    mockAuthService.handleGithubCallback.mockResolvedValueOnce({
      token: 'jwt-session-token',
    });

    const req: any = {
      headers: { cookie: 'other=1; tp_oauth_state=nonce-raw-123; foo=bar' },
    };
    const reply = createMockReply();

    await controller.githubCallback(req, 'oauth-code', 'state-123', '', reply);

    expect(mockAuthService.handleGithubCallback).toHaveBeenCalledWith(
      'oauth-code',
      'state-123',
      'nonce-raw-123',
    );
  });

  it('handles GitHub access_denied error by clearing state and redirecting to /login?error=access_denied', async () => {
    const req: any = { cookies: { tp_oauth_state: 'nonce-xyz' }, headers: {} };
    const reply = createMockReply();

    await controller.githubCallback(req, '', 'state-123', 'access_denied', reply);

    expect(reply.clearCookie).toHaveBeenCalled();
    expect(mockAuthService.clearGithubOAuthState).toHaveBeenCalledWith('state-123');
    expect(mockAuthService.handleGithubCallback).not.toHaveBeenCalled();
    expect(reply.redirect).toHaveBeenCalledWith(
      'http://localhost:3000/login?error=access_denied',
      302,
    );
  });

  it('redirects with sanitized error codes when OAuth is unconfigured or callback fails', async () => {
    mockAuthService.isGithubOAuthConfigured.mockReturnValueOnce(false);
    const unconfiguredReply = createMockReply();
    await controller.githubAuth(unconfiguredReply);
    expect(unconfiguredReply.redirect).toHaveBeenCalledWith(
      'http://localhost:3000/login?error=oauth_not_configured',
      302,
    );

    const req: any = { cookies: {}, headers: {} };

    mockAuthService.handleGithubCallback.mockRejectedValueOnce(
      new UnauthorizedException('Invalid, expired, or already used GitHub OAuth state.'),
    );
    const expiredReply = createMockReply();
    await controller.githubCallback(req, 'oauth-code', 'bad-state', '', expiredReply);
    expect(expiredReply.redirect).toHaveBeenCalledWith(
      'http://localhost:3000/login?error=expired_state',
      302,
    );

    mockAuthService.handleGithubCallback.mockRejectedValueOnce(
      new UnauthorizedException('Missing GitHub OAuth state. Please start sign-in again.'),
    );
    const invalidStateReply = createMockReply();
    await controller.githubCallback(req, 'oauth-code', '', '', invalidStateReply);
    expect(invalidStateReply.redirect).toHaveBeenCalledWith(
      'http://localhost:3000/login?error=invalid_state',
      302,
    );

    mockAuthService.handleGithubCallback.mockRejectedValueOnce(
      new GithubOAuthException(
        'no_verified_email',
        'No verified email address found on your GitHub account.',
      ),
    );
    const noEmailReply = createMockReply();
    await controller.githubCallback(req, 'oauth-code', 'valid-state', '', noEmailReply);
    expect(noEmailReply.redirect).toHaveBeenCalledWith(
      'http://localhost:3000/login?error=no_verified_email',
      302,
    );

    mockAuthService.handleGithubCallback.mockRejectedValueOnce(
      new GithubOAuthException(
        'oauth_failed',
        'Failed to retrieve email addresses from GitHub.',
      ),
    );
    const emailApiFailReply = createMockReply();
    await controller.githubCallback(
      req,
      'oauth-code',
      'valid-state',
      '',
      emailApiFailReply,
    );
    expect(emailApiFailReply.redirect).toHaveBeenCalledWith(
      'http://localhost:3000/login?error=oauth_failed',
      302,
    );

    mockAuthService.handleGithubCallback.mockRejectedValueOnce(
      new ConflictException('An account with this email already exists.'),
    );
    const conflictReply = createMockReply();
    await controller.githubCallback(req, 'oauth-code', 'valid-state', '', conflictReply);
    expect(conflictReply.redirect).toHaveBeenCalledWith(
      'http://localhost:3000/login?error=account_conflict',
      302,
    );

    mockAuthService.handleGithubCallback.mockRejectedValueOnce(
      new BadRequestException('GitHub authorization code is missing.'),
    );
    const badReqReply = createMockReply();
    await controller.githubCallback(req, '', 'valid-state', '', badReqReply);
    expect(badReqReply.redirect).toHaveBeenCalledWith(
      'http://localhost:3000/login?error=oauth_failed',
      302,
    );
  });

  it('creates and clears tp_session cookie with matching security attributes in production and domain mode', async () => {
    mockAuthService.getSessionCookieOptions.mockReturnValue({
      isProduction: true,
      domain: '.tracepulse.io',
    });
    mockAuthService.login.mockResolvedValueOnce({
      user: { id: 'u1', email: 'a@tracepulse.io' },
      projects: [],
      token: 'jwt-prod-token',
    });

    const loginReply = createMockReply();
    await controller.login(
      { email: 'a@tracepulse.io', password: 'password123' },
      loginReply,
    );

    expect(loginReply.setCookie).toHaveBeenCalledWith('tp_session', 'jwt-prod-token', {
      path: '/',
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
      maxAge: 7 * 24 * 3600,
      domain: '.tracepulse.io',
    });

    const logoutReply = createMockReply();
    await controller.logout(logoutReply);

    expect(logoutReply.clearCookie).toHaveBeenCalledWith('tp_session', {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: true,
      domain: '.tracepulse.io',
    });
  });

  it('sets and clears raw Set-Cookie headers cleanly when Fastify cookie plugin methods are absent', () => {
    const headers: Record<string, any> = {};
    const fallbackReply: any = {
      header: vi.fn((k: string, v: any) => {
        headers[k] = v;
        return fallbackReply;
      }),
      getHeader: vi.fn((k: string) => headers[k]),
    };

    clearOAuthStateCookie(fallbackReply, true);
    setSessionCookie(fallbackReply, 'jwt-123', {
      isProduction: true,
      domain: '.tracepulse.io',
    });

    expect(Array.isArray(headers['Set-Cookie'])).toBe(true);
    expect(headers['Set-Cookie'][0]).toContain(
      'tp_oauth_state=; Path=/v1/auth/github/callback; HttpOnly; SameSite=Lax; Max-Age=0',
    );
    expect(headers['Set-Cookie'][0]).toContain('; Secure');
    expect(headers['Set-Cookie'][1]).toContain(
      'tp_session=jwt-123; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800; Domain=.tracepulse.io; Secure',
    );

    const clearReplyHeaders: Record<string, any> = {};
    const clearFallbackReply: any = {
      header: vi.fn((k: string, v: any) => {
        clearReplyHeaders[k] = v;
        return clearFallbackReply;
      }),
      getHeader: vi.fn((k: string) => clearReplyHeaders[k]),
    };
    clearSessionCookie(clearFallbackReply, {
      isProduction: true,
      domain: '.tracepulse.io',
    });
    expect(clearReplyHeaders['Set-Cookie']).toContain(
      'tp_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0',
    );
    expect(clearReplyHeaders['Set-Cookie']).toContain('Domain=.tracepulse.io; Secure');

    const stateHeaders: Record<string, any> = {};
    const stateFallbackReply: any = {
      header: vi.fn((k: string, v: any) => {
        stateHeaders[k] = v;
        return stateFallbackReply;
      }),
      getHeader: vi.fn((k: string) => stateHeaders[k]),
    };
    setOAuthStateCookie(stateFallbackReply, 'nonce-abc', true);
    expect(stateHeaders['Set-Cookie']).toContain(
      'tp_oauth_state=nonce-abc; Path=/v1/auth/github/callback; HttpOnly; SameSite=Lax; Max-Age=600; Secure',
    );
  });

  it('redirects to /login?error=oauth_failed and clears state cookie when Redis fails during /github initiation', async () => {
    mockAuthService.isProduction.mockReturnValue(true);
    mockAuthService.initiateGithubOAuth.mockRejectedValueOnce(
      new Error('ECONNREFUSED 127.0.0.1:6379'),
    );

    const reply = createMockReply();
    await controller.githubAuth(reply);

    expect(reply.clearCookie).toHaveBeenCalledWith('tp_oauth_state', {
      path: '/v1/auth/github/callback',
      httpOnly: true,
      sameSite: 'lax',
      secure: true,
    });
    expect(reply.redirect).toHaveBeenCalledWith(
      'http://localhost:3000/login?error=oauth_failed',
      302,
    );
  });

  it('preserves access_denied and clears cookie when Redis fails during cancellation cleanup', async () => {
    mockAuthService.isProduction.mockReturnValue(true);
    mockAuthService.clearGithubOAuthState.mockRejectedValueOnce(
      new Error('Redis timeout'),
    );

    const req: any = { cookies: { tp_oauth_state: 'nonce-xyz' }, headers: {} };
    const reply = createMockReply();
    await controller.githubCallback(req, '', 'state-123', 'access_denied', reply);

    expect(reply.clearCookie).toHaveBeenCalledWith('tp_oauth_state', {
      path: '/v1/auth/github/callback',
      httpOnly: true,
      sameSite: 'lax',
      secure: true,
    });
    expect(reply.redirect).toHaveBeenCalledWith(
      'http://localhost:3000/login?error=access_denied',
      302,
    );
  });
});
