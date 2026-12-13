import { describe, it, expect, beforeEach, vi } from 'vitest';
import { JwtAuthGuard } from './jwt-auth.guard';
import { UnauthorizedException } from '@nestjs/common';

describe('JwtAuthGuard', () => {
  let guard: JwtAuthGuard;
  let mockAuthService: any;
  let mockPrisma: any;

  beforeEach(() => {
    mockAuthService = {
      verifyToken: vi.fn(),
    };
    mockPrisma = {
      user: {
        findUnique: vi.fn(),
      },
    };
    guard = new JwtAuthGuard(mockAuthService as any, mockPrisma as any);
  });

  const createMockContext = (request: any) => ({
    switchToHttp: () => ({
      getRequest: () => request,
    }),
  });

  it('authenticates successfully with valid tp_session cookie', async () => {
    const user = { id: 'user-1', email: 'test@tracepulse.io', role: 'ADMIN' };
    mockAuthService.verifyToken.mockReturnValueOnce({ sub: 'user-1', email: 'test@tracepulse.io' });
    mockPrisma.user.findUnique.mockResolvedValueOnce(user);

    const req: any = {
      cookies: { tp_session: 'valid-jwt-token' },
      headers: {},
    };

    const result = await guard.canActivate(createMockContext(req) as any);
    expect(result).toBe(true);
    expect(req.user).toEqual(user);
    expect(mockAuthService.verifyToken).toHaveBeenCalledWith('valid-jwt-token');
  });

  it('authenticates successfully with raw Cookie header string', async () => {
    const user = { id: 'user-2', email: 'raw@tracepulse.io', role: 'MEMBER' };
    mockAuthService.verifyToken.mockReturnValueOnce({ sub: 'user-2', email: 'raw@tracepulse.io' });
    mockPrisma.user.findUnique.mockResolvedValueOnce(user);

    const req: any = {
      headers: { cookie: 'other=123; tp_session=cookie-raw-token; other2=456' },
    };

    const result = await guard.canActivate(createMockContext(req) as any);
    expect(result).toBe(true);
    expect(req.user).toEqual(user);
    expect(mockAuthService.verifyToken).toHaveBeenCalledWith('cookie-raw-token');
  });

  it('authenticates successfully with Authorization: Bearer <token>', async () => {
    const user = { id: 'user-3', email: 'bearer@tracepulse.io' };
    mockAuthService.verifyToken.mockReturnValueOnce({ sub: 'user-3' });
    mockPrisma.user.findUnique.mockResolvedValueOnce(user);

    const req: any = {
      headers: { authorization: 'Bearer header-bearer-token' },
    };

    const result = await guard.canActivate(createMockContext(req) as any);
    expect(result).toBe(true);
    expect(req.user).toEqual(user);
    expect(mockAuthService.verifyToken).toHaveBeenCalledWith('header-bearer-token');
  });

  it('throws UnauthorizedException when no token is present', async () => {
    const req: any = {
      headers: {},
      cookies: {},
    };

    await expect(guard.canActivate(createMockContext(req) as any)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('throws UnauthorizedException when token verification fails', async () => {
    mockAuthService.verifyToken.mockImplementationOnce(() => {
      throw new Error('jwt expired');
    });

    const req: any = {
      cookies: { tp_session: 'expired-token' },
    };

    await expect(guard.canActivate(createMockContext(req) as any)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('throws UnauthorizedException instead of URIError on malformed percent-encoded tp_session cookie', async () => {
    const req: any = {
      headers: { cookie: 'tp_session=%E0%A4%A' },
    };

    await expect(guard.canActivate(createMockContext(req) as any)).rejects.toThrow(
      UnauthorizedException,
    );
    expect(mockAuthService.verifyToken).not.toHaveBeenCalled();
  });
});
