import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  OnModuleDestroy,
  Optional,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RedisService } from '../redis/redis.service';

export const RATE_LIMIT_KEY = 'rate_limit_options';

export interface RateLimitOptions {
  limit: number;
  windowSec?: number;
  keyPrefix?: string;
}

export const RateLimit = (options: RateLimitOptions) =>
  SetMetadata(RATE_LIMIT_KEY, options);

interface MemoryBucket {
  count: number;
  expiresAt: number;
}

const MAX_MEMORY_BUCKETS = 10_000;

/**
 * Checks a fixed-window rate limit using Redis `INCR`/`EXPIRE` with an in-memory fallback.
 * Throws `429 Too Many Requests` when `limit` is exceeded.
 */
export async function checkRateLimit(
  redisService: RedisService | undefined,
  bucketKey: string,
  limit: number,
  windowSec = 60,
  memoryStore?: Map<string, MemoryBucket>,
): Promise<void> {
  if (!Number.isFinite(limit) || limit <= 0) {
    return;
  }

  const redisClient =
    typeof redisService?.getClient === 'function'
      ? redisService.getClient()
      : undefined;

  if (redisClient && typeof redisClient.incr === 'function') {
    try {
      const count = await redisClient.incr(bucketKey);
      if (count === 1 && typeof redisClient.expire === 'function') {
        await redisClient.expire(bucketKey, windowSec);
      }
      if (count > limit) {
        throw new HttpException(
          'Rate limit exceeded. Please retry shortly.',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      return;
    } catch (err) {
      if (err instanceof HttpException) {
        throw err;
      }
      // Fall through to in-memory limiter if Redis errors transiently
    }
  }

  if (!memoryStore) return;

  const now = Date.now();
  const existing = memoryStore.get(bucketKey);
  if (!existing || existing.expiresAt <= now) {
    if (memoryStore.size >= MAX_MEMORY_BUCKETS) {
      // First prune expired entries to avoid evicting active rate-limit windows
      for (const [k, v] of memoryStore.entries()) {
        if (v.expiresAt <= now) {
          memoryStore.delete(k);
        }
      }
      if (memoryStore.size >= MAX_MEMORY_BUCKETS) {
        const firstKey = memoryStore.keys().next().value;
        if (firstKey) memoryStore.delete(firstKey);
      }
    }
    memoryStore.set(bucketKey, {
      count: 1,
      expiresAt: now + windowSec * 1000,
    });
    return;
  }

  existing.count += 1;
  if (existing.count > limit) {
    throw new HttpException(
      'Rate limit exceeded. Please retry shortly.',
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}

/**
 * Redis-backed (with in-memory fallback) rate-limiting guard for auth and public webhook routes.
 */
@Injectable()
export class RateLimitGuard implements CanActivate, OnModuleDestroy {
  private readonly memoryBuckets = new Map<string, MemoryBucket>();

  constructor(
    @Optional() private readonly reflector?: Reflector,
    @Optional() private readonly redisService?: RedisService,
  ) {}

  onModuleDestroy() {
    this.memoryBuckets.clear();
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const handler = context.getHandler();
    const targetClass = context.getClass();

    const options = this.reflector
      ? this.reflector.getAllAndOverride<RateLimitOptions | undefined>(
          RATE_LIMIT_KEY,
          [handler, targetClass],
        )
      : (Reflect.getMetadata(RATE_LIMIT_KEY, handler) as
          | RateLimitOptions
          | undefined) ??
        (Reflect.getMetadata(RATE_LIMIT_KEY, targetClass) as
          | RateLimitOptions
          | undefined);

    if (!options) {
      return true;
    }

    const request = context.switchToHttp().getRequest();
    const forwardedFor = request?.headers?.['x-forwarded-for'];
    const clientIp =
      (typeof request?.ip === 'string' && request.ip) ||
      (typeof forwardedFor === 'string'
        ? forwardedFor.split(',')[0].trim()
        : undefined) ||
      request?.socket?.remoteAddress ||
      'unknown';

    const prefix = options.keyPrefix || `${targetClass.name}:${handler.name}`;
    const windowSec = options.windowSec ?? 60;
    const bucketKey = `ratelimit:${prefix}:${clientIp}`;

    await checkRateLimit(
      this.redisService,
      bucketKey,
      options.limit,
      windowSec,
      this.memoryBuckets,
    );

    return true;
  }
}
