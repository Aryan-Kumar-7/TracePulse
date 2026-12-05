import {
  Body,
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Post,
  Res,
} from '@nestjs/common';
import { FastifyReply } from 'fastify';
import { IngestionService } from './ingestion.service';
import { ExportTraceServiceRequestDto } from './dto/otlp-trace.dto';
import { ExportTraceServiceResponse } from '@tracepulse/shared';

@Controller('v1/traces')
export class IngestionController {
  constructor(private readonly ingestionService: IngestionService) {}

  /**
   * OpenTelemetry OTLP/HTTP JSON standard ingestion endpoint.
   * Specification: ExportTraceServiceRequest -> ExportTraceServiceResponse
   * Authenticated via header 'x-tracepulse-key': 'tp_live_...'
   */
  @Post()
  @HttpCode(HttpStatus.OK)
  async ingestTraces(
    @Body() body: ExportTraceServiceRequestDto,
    @Headers('x-tracepulse-key') tracePulseKey: string | undefined,
    @Headers('x-tracepulse-api-key') tracePulseApiKey: string | undefined,
    @Headers('authorization') authHeader: string | undefined,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<ExportTraceServiceResponse> {
    const rawApiKey =
      tracePulseKey ||
      tracePulseApiKey ||
      (authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : undefined);

    const result = await this.ingestionService.ingestTraces(body, rawApiKey);

    // Provide high-throughput observability metadata in response headers
    reply.header('X-TracePulse-Ingested-Spans', result.totalSpans.toString());
    reply.header('X-TracePulse-Duration-Ms', result.durationMs.toString());
    reply.header('X-TracePulse-Project-Id', result.projectId);

    return result.response;
  }
}
