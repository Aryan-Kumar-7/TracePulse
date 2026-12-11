import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { NotificationChannelType } from '@prisma/client';
import { SlackService } from './slack.service';

describe('SlackService', () => {
  let service: SlackService;
  let mockEngine: any;
  const originalFetch = global.fetch;

  const validUrl =
    'https://hooks.slack.com/services/T01234567/B01234567/abcDEF1234567890';

  const testEvent = {
    eventType: 'TEST' as const,
    severity: 'P3' as const,
    title: 'Test',
    summary: 'Connectivity check',
    projectId: 'proj-1',
    projectName: 'Core',
  };

  beforeEach(() => {
    mockEngine = {
      registerProvider: vi.fn(),
    };
    service = new SlackService(mockEngine);
  });

  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('registers itself with NotificationEngineService on module init', () => {
    service.onModuleInit();
    expect(mockEngine.registerProvider).toHaveBeenCalledWith(service);
    expect(service.type).toBe(NotificationChannelType.SLACK);
  });

  it('sends via Slack Bot API (chat.postMessage) with thread_ts and returns messageTs', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({ ok: true, ts: '1700000000.123456', channel: 'C12345' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    global.fetch = fetchMock as any;

    const result = await service.send(
      {
        botToken: 'xoxb-test-token',
        channelId: 'C12345',
        threadTs: '1700000000.000001',
      },
      { ...testEvent, eventType: 'INCIDENT_RESOLVED' },
    );

    expect(result).toEqual({
      messageTs: '1700000000.123456',
      channelId: 'C12345',
    });
    expect(fetchMock).toHaveBeenCalledWith(
      'https://slack.com/api/chat.postMessage',
      expect.objectContaining({
        method: 'POST',
        redirect: 'manual',
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          Authorization: 'Bearer xoxb-test-token',
        },
      }),
    );

    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.channel).toBe('C12345');
    expect(body.thread_ts).toBe('1700000000.000001');
  });

  it('surfaces helpful Bot API errors such as not_in_channel', async () => {
    global.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: false, error: 'not_in_channel' }), {
        status: 200,
      }),
    ) as any;

    await expect(
      service.send(
        { botToken: 'xoxb-test-token', channelId: 'C_PRIV' },
        testEvent,
      ),
    ).rejects.toThrow('/invite @TracePulse');
  });

  it('posts JSON payload via webhook fallback with redirect=manual and succeeds on 200 ok', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response('ok', { status: 200 }),
    );
    global.fetch = fetchMock as any;

    await expect(
      service.send({ webhookUrl: validUrl }, testEvent),
    ).resolves.toBeUndefined();

    expect(fetchMock).toHaveBeenCalledWith(
      validUrl,
      expect.objectContaining({
        method: 'POST',
        redirect: 'manual',
        headers: { 'Content-Type': 'application/json' },
      }),
    );
  });

  it('throws clear errors on Slack webhook 400, 404, 429, and 3xx redirects', async () => {
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response('invalid_blocks', { status: 400 }))
      .mockResolvedValueOnce(new Response('no_team', { status: 404 }))
      .mockResolvedValueOnce(
        new Response('rate_limited', {
          status: 429,
          headers: { 'retry-after': '15' },
        }),
      )
      .mockResolvedValueOnce(new Response('', { status: 302 })) as any;

    await expect(
      service.send({ webhookUrl: validUrl }, testEvent),
    ).rejects.toThrow('400: invalid_blocks');
    await expect(
      service.send({ webhookUrl: validUrl }, testEvent),
    ).rejects.toThrow('404: no_team');
    await expect(
      service.send({ webhookUrl: validUrl }, testEvent),
    ).rejects.toThrow('retry after 15s');
    await expect(
      service.send({ webhookUrl: validUrl }, testEvent),
    ).rejects.toThrow('unexpected redirect (302)');
  });
});
