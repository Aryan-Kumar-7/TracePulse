import { BadRequestException } from '@nestjs/common';

const SLACK_WEBHOOK_PATH_REGEX =
  /^\/services\/[A-Za-z0-9]+\/[A-Za-z0-9]+\/[A-Za-z0-9]+$/;

/**
 * Strictly validates a Slack Incoming Webhook URL to prevent SSRF attacks.
 * Only allows `https://hooks.slack.com/services/<team>/<bot>/<token>` with no
 * embedded credentials, custom ports, query params, or path traversal.
 */
export function validateSlackWebhookUrl(rawUrl: string): string {
  const trimmed = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!trimmed) {
    throw new BadRequestException('Slack webhook URL is required.');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new BadRequestException('Slack webhook URL must be a valid URL.');
  }

  if (parsed.protocol !== 'https:') {
    throw new BadRequestException(
      'Slack webhook URL must use the HTTPS protocol.',
    );
  }

  if (parsed.username || parsed.password) {
    throw new BadRequestException(
      'Slack webhook URL must not contain embedded credentials.',
    );
  }

  if (parsed.port) {
    throw new BadRequestException(
      'Slack webhook URL must not specify a custom port.',
    );
  }

  if (parsed.hostname.toLowerCase() !== 'hooks.slack.com') {
    throw new BadRequestException(
      'Slack webhook URL must point to hooks.slack.com.',
    );
  }

  if (parsed.search || parsed.hash) {
    throw new BadRequestException(
      'Slack webhook URL must not include query parameters or fragments.',
    );
  }

  if (!SLACK_WEBHOOK_PATH_REGEX.test(parsed.pathname)) {
    throw new BadRequestException(
      'Slack webhook URL must match https://hooks.slack.com/services/<T...>/<B...>/<token>.',
    );
  }

  return `${parsed.origin}${parsed.pathname}`;
}
