import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { NotificationChannelType } from '@prisma/client';
import { NotificationEngineService } from '../notifications/notification-engine.service';
import {
  NotificationDeliveryTarget,
  NotificationEvent,
  NotificationProvider,
  ProviderSendResult,
} from '../notifications/notifications.types';
import { validateSlackWebhookUrl } from './slack-webhook.validator';
import { formatSlackMessage } from './slack-payload.formatter';

const SLACK_REQUEST_TIMEOUT_MS = 5000;

@Injectable()
export class SlackService implements NotificationProvider, OnModuleInit {
  readonly type = NotificationChannelType.SLACK;
  private readonly logger = new Logger(SlackService.name);

  constructor(
    private readonly notificationEngine: NotificationEngineService,
  ) {}

  onModuleInit() {
    this.notificationEngine.registerProvider(this);
  }

  /**
   * Dispatches a Slack Block Kit message either via OAuth Bot API (`chat.postMessage`)
   * or via an Incoming Webhook URL fallback.
   */
  async send(
    target: NotificationDeliveryTarget,
    event: NotificationEvent,
  ): Promise<ProviderSendResult | void> {
    if (target.botToken && target.channelId) {
      return this.sendViaBotApi(
        target.botToken,
        target.channelId,
        event,
        target.threadTs,
      );
    }

    if (target.webhookUrl) {
      await this.sendViaWebhook(target.webhookUrl, event);
      return;
    }

    throw new Error(
      'Slack delivery target requires either (botToken + channelId) or webhookUrl.',
    );
  }

  private async sendViaBotApi(
    botToken: string,
    channelId: string,
    event: NotificationEvent,
    threadTs?: string | null,
  ): Promise<ProviderSendResult> {
    const payload = formatSlackMessage(event);

    const response = await fetch('https://slack.com/api/chat.postMessage', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        Authorization: `Bearer ${botToken}`,
      },
      body: JSON.stringify({
        channel: channelId,
        text: payload.text,
        blocks: payload.blocks,
        ...(threadTs ? { thread_ts: threadTs } : {}),
      }),
      redirect: 'manual',
      signal: AbortSignal.timeout(SLACK_REQUEST_TIMEOUT_MS),
    });

    if (response.status >= 300 && response.status < 400) {
      throw new Error(
        `Slack API responded with unexpected redirect (${response.status}).`,
      );
    }

    if (response.status === 429) {
      const retryAfter = response.headers.get('retry-after');
      throw new Error(
        `Slack rate limit exceeded (429)${retryAfter ? ` — retry after ${retryAfter}s` : ''}.`,
      );
    }

    const data = (await response.json()) as {
      ok?: boolean;
      error?: string;
      ts?: string;
      channel?: string;
    };

    if (!response.ok || !data?.ok) {
      if (data?.error === 'not_in_channel') {
        throw new Error(
          'Bot is not in this private Slack channel. Run /invite @TracePulse in the channel and retry.',
        );
      }
      if (data?.error === 'token_revoked' || data?.error === 'invalid_auth') {
        throw new Error(
          `Slack authorization expired (${data.error}). Reconnect Slack in Settings.`,
        );
      }
      throw new Error(
        `Slack chat.postMessage failed: ${data?.error || response.statusText || response.status}`,
      );
    }

    return {
      messageTs: data.ts,
      channelId: data.channel || channelId,
    };
  }

  private async sendViaWebhook(
    webhookUrl: string,
    event: NotificationEvent,
  ): Promise<void> {
    const validatedUrl = validateSlackWebhookUrl(webhookUrl);
    const payload = formatSlackMessage(event);

    const response = await fetch(validatedUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      redirect: 'manual',
      signal: AbortSignal.timeout(SLACK_REQUEST_TIMEOUT_MS),
    });

    if (response.status >= 300 && response.status < 400) {
      throw new Error(
        `Slack webhook responded with unexpected redirect (${response.status}).`,
      );
    }

    const bodyText = (await response.text()).trim();

    if (!response.ok) {
      if (response.status === 429) {
        const retryAfter = response.headers.get('retry-after');
        throw new Error(
          `Slack rate limit exceeded (429)${retryAfter ? ` — retry after ${retryAfter}s` : ''}.`,
        );
      }

      if (response.status === 404) {
        throw new Error(
          `Slack webhook URL is invalid or revoked (404: ${bodyText || 'not_found'}).`,
        );
      }

      if (response.status === 400) {
        throw new Error(
          `Slack rejected payload (400: ${bodyText || 'invalid_payload'}).`,
        );
      }

      throw new Error(
        `Slack webhook returned HTTP ${response.status}: ${bodyText || response.statusText}`,
      );
    }

    if (bodyText && bodyText.toLowerCase() !== 'ok') {
      this.logger.warn(`Unexpected Slack 200 body: ${bodyText}`);
    }
  }
}
