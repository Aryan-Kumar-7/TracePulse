import { describe, it, expect } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { validateSlackWebhookUrl } from './slack-webhook.validator';

describe('validateSlackWebhookUrl', () => {
  it('accepts valid Slack Incoming Webhook URLs and normalizes whitespace', () => {
    const valid =
      '  https://hooks.slack.com/services/T01234567/B01234567/abcDEF1234567890  ';
    expect(validateSlackWebhookUrl(valid)).toBe(
      'https://hooks.slack.com/services/T01234567/B01234567/abcDEF1234567890',
    );
  });

  it('rejects non-HTTPS URLs', () => {
    expect(() =>
      validateSlackWebhookUrl(
        'http://hooks.slack.com/services/T01234567/B01234567/abcDEF1234',
      ),
    ).toThrow(BadRequestException);
  });

  it('rejects SSRF targets such as localhost, private IPs, metadata IPs, and non-Slack hosts', () => {
    const targets = [
      'https://localhost/services/T1/B1/tok',
      'https://127.0.0.1/services/T1/B1/tok',
      'https://169.254.169.254/latest/meta-data',
      'https://discord.com/api/webhooks/123/abc',
      'https://evil-hooks.slack.com/services/T1/B1/tok',
      'https://hooks.slack.com.evil.com/services/T1/B1/tok',
    ];

    for (const target of targets) {
      expect(() => validateSlackWebhookUrl(target)).toThrow(BadRequestException);
    }
  });

  it('rejects embedded credentials, custom ports, query params, fragments, and invalid paths', () => {
    const malformed = [
      'https://user:pass@hooks.slack.com/services/T1/B1/tok',
      'https://hooks.slack.com:8443/services/T1/B1/tok',
      'https://hooks.slack.com/services/T1/B1/tok?foo=bar',
      'https://hooks.slack.com/services/T1/B1/tok#frag',
      'https://hooks.slack.com/api/chat.postMessage',
      'https://hooks.slack.com/services/T1/B1',
      'https://hooks.slack.com/services/T1/../tok',
      '',
    ];

    for (const url of malformed) {
      expect(() => validateSlackWebhookUrl(url)).toThrow(BadRequestException);
    }
  });
});
