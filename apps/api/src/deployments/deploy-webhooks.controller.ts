import {
  Body,
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { FastifyRequest } from 'fastify';
import { RateLimit, RateLimitGuard } from '../common/rate-limit.guard';
import { DeploymentsService } from './deployments.service';

type RawBodyRequest = FastifyRequest & { rawBody?: Buffer };

@Controller('v1/webhooks/deployments')
export class DeployWebhooksController {
  constructor(private readonly deploymentsService: DeploymentsService) {}

  private extractRawBody(req: RawBodyRequest | undefined, body: unknown): Buffer | string {
    if (req?.rawBody && Buffer.isBuffer(req.rawBody)) {
      return req.rawBody;
    }
    if (typeof req?.rawBody === 'string') {
      return req.rawBody;
    }
    return JSON.stringify(body ?? {});
  }

  /**
   * Per-project Vercel webhook receiver verified via HMAC-SHA1 `x-vercel-signature`.
   */
  @Post('vercel/:webhookPublicId')
  @UseGuards(RateLimitGuard)
  @RateLimit({ limit: 120, windowSec: 60, keyPrefix: 'webhook:vercel' })
  @HttpCode(HttpStatus.OK)
  async receiveVercelWebhook(
    @Param('webhookPublicId') webhookPublicId: string,
    @Req() req: RawBodyRequest,
    @Body() body: any,
    @Headers('x-vercel-signature') signature: string | undefined,
  ) {
    const rawBody = this.extractRawBody(req, body);
    return this.deploymentsService.handleVercelWebhook(
      webhookPublicId,
      rawBody,
      body,
      signature,
    );
  }

  /**
   * Per-project Render webhook receiver verified via Svix `webhook-signature` or `render-signature`.
   */
  @Post('render/:webhookPublicId')
  @UseGuards(RateLimitGuard)
  @RateLimit({ limit: 120, windowSec: 60, keyPrefix: 'webhook:render' })
  @HttpCode(HttpStatus.OK)
  async receiveRenderWebhook(
    @Param('webhookPublicId') webhookPublicId: string,
    @Req() req: RawBodyRequest,
    @Body() body: any,
    @Headers('webhook-signature') webhookSignature: string | undefined,
    @Headers('render-signature') renderSignature: string | undefined,
    @Headers('x-render-signature') xRenderSignature: string | undefined,
    @Headers('webhook-id') webhookId: string | undefined,
    @Headers('webhook-timestamp') webhookTimestamp: string | undefined,
  ) {
    const rawBody = this.extractRawBody(req, body);
    return this.deploymentsService.handleRenderWebhook(
      webhookPublicId,
      rawBody,
      body,
      {
        webhookSignature,
        renderSignature: renderSignature || xRenderSignature,
        webhookId,
        webhookTimestamp,
      },
    );
  }
}
