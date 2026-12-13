import 'reflect-metadata';
import { describe, it, expect, vi } from 'vitest';
import { ExecutionContext, HttpException, HttpStatus } from '@nestjs/common';
import { RateLimit, RateLimitGuard, checkRateLimit } from './rate-limit.guard';

describe('RateLimitGuard & checkRateLimit', () => {
  it('enforces fixed-window limits in Redis and throws 429 once exceeded', async () => {
    let counter = 0;
    const mockRedis = {
      getClient: () => ({
        incr: vi.fn(async () => ++counter),
        expire: vi.fn(async () => 1),
      }),
    } as any;

    await checkRateLimit(mockRedis, 'ratelimit:test:key1', 2, 60);
    await checkRateLimit(mockRedis, 'ratelimit:test:key1', 2, 60);

    try {
      await checkRateLimit(mockRedis, 'ratelimit:test:key1', 2, 60);
      expect.unreachable('Expected 429 Too Many Requests');
    } catch (err) {
      expect(err).toBeInstanceOf(HttpException);
      expect((err as HttpException).getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
    }
  });

  it('enforces in-memory fallback rate limiting in RateLimitGuard when Redis is unavailable', async () => {
    class TestCtrl {
      @RateLimit({ limit: 2, windowSec: 60, keyPrefix: 'test:login' })
      login() {}
    }

    const guard = new RateLimitGuard();
    const ctx = {
      getHandler: () => TestCtrl.prototype.login,
      getClass: () => TestCtrl,
      switchToHttp: () => ({
        getRequest: () => ({
          ip: '203.0.113.10',
          headers: {},
        }),
      }),
    } as unknown as ExecutionContext;

    expect(await guard.canActivate(ctx)).toBe(true);
    expect(await guard.canActivate(ctx)).toBe(true);
    await expect(guard.canActivate(ctx)).rejects.toThrow(HttpException);
  });
});
