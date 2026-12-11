import { describe, it, expect } from 'vitest';
import { formatSlackMessage } from './slack-payload.formatter';

describe('formatSlackMessage', () => {
  it('formats a valid Slack Block Kit payload for TEST events with non-empty text fallback', () => {
    const payload = formatSlackMessage({
      eventType: 'TEST',
      severity: 'P3',
      title: 'TracePulse Integration Connected',
      summary: 'Test notification from TracePulse Core.',
      projectId: 'proj-1',
      projectName: 'TracePulse Core',
      incidentUrl: 'http://localhost:3000/incidents',
      timestamp: '2026-12-12T00:00:00.000Z',
    });

    expect(payload.text).toContain('TracePulse Core');
    expect(Array.isArray(payload.blocks)).toBe(true);
    expect(payload.blocks[0].type).toBe('header');
    expect(payload.blocks[0].text.text.length).toBeGreaterThan(0);

    const actions = payload.blocks.find((b) => b.type === 'actions');
    expect(actions?.elements?.[0]?.url).toBe('http://localhost:3000/incidents');
  });

  it('formats incident payloads with metrics, suspect commit, and deep-links', () => {
    const payload = formatSlackMessage({
      eventType: 'INCIDENT_OPENED',
      severity: 'P1',
      title: 'checkout-service incident',
      summary: '### Error spike in payment gateway timeout',
      projectId: 'proj-1',
      projectName: 'Payments Prod',
      serviceName: 'checkout-service',
      incidentId: 'inc-123',
      errorRate: 34.5,
      p99LatencyMs: 2450,
      traceId: 'trace-999',
      suspectCommit: {
        sha: 'abcdef1234567890',
        message: 'Increase DB pool timeout',
        author: 'alice',
        url: 'https://github.com/acme/pay/commit/abcdef1234567890',
      },
      incidentUrl: 'http://localhost:3000/incidents?id=inc-123',
      traceUrl: 'http://localhost:3000/traces?id=trace-999',
    });

    expect(payload.text).toContain('[P1 INCIDENT] checkout-service');
    expect(payload.text).not.toContain('###');
    const serialized = JSON.stringify(payload);
    expect(serialized).toContain('34.50%');
    expect(serialized).toContain('2450ms');
    expect(serialized).toContain('abcdef1');
    expect(serialized).toContain('http://localhost:3000/traces?id=trace-999');
  });
});
