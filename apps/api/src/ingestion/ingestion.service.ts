import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { RedisService } from '../redis/redis.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  ExportTraceServiceRequest,
  ExportTraceServiceResponse,
  REDIS_STREAMS,
} from '@tracepulse/shared';
import { normalizeExportTraceRequest } from './otlp.normalizer';
import { hashApiKey } from '../auth/api-key.util';
import { checkRateLimit } from '../common/rate-limit.guard';

export interface IngestionResult {
  totalSpans: number;
  traceBatches: number;
  durationMs: number;
  projectId: string;
  response: ExportTraceServiceResponse;
}

@Injectable()
export class IngestionService {
  private readonly logger = new Logger(IngestionService.name);
  private readonly streamKey: string;

  constructor(
    private readonly redisService: RedisService,
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
  ) {
    this.streamKey =
      this.configService.get<string>('redis.streamKey') || REDIS_STREAMS.TRACES;
  }

  /**
   * Resolves the target projectId from an API key token (x-tracepulse-key).
   * If unauthenticated, falls back gracefully to a default project for seamless local testing.
   */
  async resolveProjectId(apiKeyRaw?: string): Promise<string> {
    const key = apiKeyRaw?.trim();

    if (key) {
      const keyHash = hashApiKey(key);
      const apiKey = await this.prisma.apiKey.findUnique({
        where: { keyHash },
        select: { id: true, projectId: true, rateLimit: true },
      });

      if (!apiKey) {
        throw new UnauthorizedException(
          'Invalid or revoked TracePulse API Key. Check your x-tracepulse-key header.',
        );
      }

      if (apiKey.rateLimit && apiKey.rateLimit > 0) {
        await checkRateLimit(
          this.redisService,
          `ratelimit:apikey:${apiKey.id}`,
          apiKey.rateLimit,
          60,
        );
      }

      // Update lastUsedAt asynchronously without blocking ingestion
      this.prisma.apiKey
        .update({
          where: { id: apiKey.id },
          data: { lastUsedAt: new Date() },
        })
        .catch((err) =>
          this.logger.debug(`Could not update apiKey lastUsedAt: ${err.message}`),
        );

      return apiKey.projectId;
    }

    const isProduction =
      this.configService?.get<string>('nodeEnv') === 'production' ||
      process.env.NODE_ENV === 'production';
    if (isProduction) {
      throw new UnauthorizedException(
        'TracePulse API Key is required. Provide x-tracepulse-key header.',
      );
    }

    // Graceful unauthenticated fallback for local debugging & test harnesses
    const defaultProject = await this.prisma.project.findFirst({
      orderBy: { createdAt: 'asc' },
      select: { id: true },
    });

    if (defaultProject) {
      return defaultProject.id;
    }

    // If no projects exist in the system yet, auto-provision a default demo project
    let demoUser = await this.prisma.user.findFirst();
    if (!demoUser) {
      demoUser = await this.prisma.user.create({
        data: {
          email: 'demo@tracepulse.internal',
          name: 'TracePulse Demo',
          role: 'ADMIN',
        },
      });
    }

    const createdProject = await this.prisma.project.create({
      data: {
        name: 'Default Project',
        slug: 'default-project',
        ownerId: demoUser.id,
      },
      select: { id: true },
    });

    return createdProject.id;
  }

  /**
   * Process OpenTelemetry OTLP trace batch, normalize to domain spans,
   * attach target projectId, and push to Redis Stream buffer with non-blocking pipelined execution.
   */
  async ingestTraces(
    request: ExportTraceServiceRequest,
    apiKeyRaw?: string,
  ): Promise<IngestionResult> {
    const startTime = performance.now();

    const projectId = await this.resolveProjectId(apiKeyRaw);
    const { payloads, totalSpans } = normalizeExportTraceRequest(request, projectId);

    if (totalSpans === 0 || payloads.length === 0) {
      return {
        totalSpans: 0,
        traceBatches: 0,
        durationMs: Math.round(performance.now() - startTime),
        projectId,
        response: { partialSuccess: {} },
      };
    }

    try {
      if (payloads.length === 1) {
        await this.redisService.xAddStream(this.streamKey, payloads[0]);
      } else {
        await this.redisService.xAddBatchStream(this.streamKey, payloads);
      }

      const durationMs = Math.round((performance.now() - startTime) * 100) / 100;
      this.logger.log(
        `Ingested ${totalSpans} spans across ${payloads.length} trace batches into project ${projectId} in ${durationMs}ms`,
      );

      return {
        totalSpans,
        traceBatches: payloads.length,
        durationMs,
        projectId,
        response: { partialSuccess: {} },
      };
    } catch (err: any) {
      this.logger.error(
        `Failed to buffer ${totalSpans} spans to Redis stream: ${err?.message || err}`,
        err?.stack,
      );
      throw err;
    }
  }
}
