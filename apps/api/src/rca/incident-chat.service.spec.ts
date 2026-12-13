import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IncidentChatRole } from '@prisma/client';
import {
  IncidentChatService,
  MAX_CHAT_MESSAGE_LENGTH,
} from './incident-chat.service';
import { SpanTreeService } from './span-tree.service';

describe('IncidentChatService', () => {
  let service: IncidentChatService;
  let mockPrisma: any;
  let mockClickHouse: any;
  let spanTreeService: SpanTreeService;
  let configService: ConfigService;
  const originalGeminiKey = process.env.GEMINI_API_KEY;

  const baseIncident: any = {
    id: 'inc-1',
    projectId: 'proj-1',
    serviceName: 'order-service',
    traceId: '11111111222233334444555555555555',
    errorRate: 42.5,
    p99LatencyMs: 2480,
    summary: 'P1 Checkout failure spike in order-service',
    rootCauseMarkdown: '## Executive Summary & Severity\nDatabase lock timeout on orders table.',
    status: 'INVESTIGATING',
    severity: 'P1',
    suspectCommitSha: 'abcdef1234567890',
    suspectCommitMessage: 'feat(orders): lock pending rows with FOR UPDATE',
    suspectCommitAuthor: 'aryan',
    suspectCommitUrl: 'https://github.com/org/repo/commit/abcdef1234567890',
    createdAt: new Date('2026-12-12T06:00:00.000Z'),
    updatedAt: new Date('2026-12-12T06:01:00.000Z'),
  };

  const sampleSpans = [
    {
      trace_id: '11111111-2222-3333-4444-555555555555',
      span_id: 'span-root',
      parent_span_id: '',
      service_name: 'order-service',
      name: 'POST /v1/orders/checkout',
      kind: 'SERVER',
      start_time: '2026-12-12 06:00:00.000000',
      end_time: '2026-12-12 06:00:02.450000',
      duration_ms: 2450,
      status_code: 'ERROR',
      status_message: 'HTTP 500 Internal Server Error',
      attributes: { 'http.status_code': '500' },
    },
    {
      trace_id: '11111111-2222-3333-4444-555555555555',
      span_id: 'span-db',
      parent_span_id: 'span-root',
      service_name: 'postgres',
      name: 'SELECT * FROM orders WHERE status = PENDING FOR UPDATE',
      kind: 'CLIENT',
      start_time: '2026-12-12 06:00:00.040000',
      end_time: '2026-12-12 06:00:02.440000',
      duration_ms: 2400,
      status_code: 'ERROR',
      status_message: 'QueryTimeoutException: Lock wait timeout exceeded',
      attributes: {
        'db.system': 'postgresql',
        'db.statement': 'SELECT * FROM orders WHERE status = $1 FOR UPDATE',
        'exception.type': 'QueryTimeoutException',
        'exception.message': 'Lock wait timeout exceeded on table orders',
      },
    },
  ];

  beforeEach(() => {
    delete process.env.GEMINI_API_KEY;
    mockPrisma = {
      incident: {
        findUnique: vi.fn().mockResolvedValue(baseIncident),
      },
      incidentChatMessage: {
        findMany: vi.fn().mockResolvedValue([]),
        create: vi.fn().mockImplementation(async ({ data }: any) => ({
          id: `msg-${Math.random().toString(36).slice(2, 8)}`,
          incidentId: data.incidentId,
          userId: data.userId,
          role: data.role,
          content: data.content,
          provider: data.provider ?? null,
          createdAt: new Date('2026-12-12T06:05:00.000Z'),
        })),
        deleteMany: vi.fn().mockResolvedValue({ count: 2 }),
      },
    };

    mockClickHouse = {
      getClient: vi.fn().mockReturnValue({
        query: vi.fn().mockResolvedValue({
          json: vi.fn().mockResolvedValue(sampleSpans),
        }),
      }),
    };

    spanTreeService = new SpanTreeService(mockClickHouse);
    configService = new ConfigService({});
    service = new IncidentChatService(
      mockPrisma,
      mockClickHouse,
      spanTreeService,
      configService,
    );
  });

  afterEach(() => {
    if (originalGeminiKey !== undefined) {
      process.env.GEMINI_API_KEY = originalGeminiKey;
    } else {
      delete process.env.GEMINI_API_KEY;
    }
  });

  it('rejects empty, whitespace-only, or oversized user messages', () => {
    expect(() => service.validateAndNormalizeMessage('')).toThrow(
      BadRequestException,
    );
    expect(() => service.validateAndNormalizeMessage('   \n\t  ')).toThrow(
      BadRequestException,
    );
    expect(() =>
      service.validateAndNormalizeMessage('a'.repeat(MAX_CHAT_MESSAGE_LENGTH + 1)),
    ).toThrow(BadRequestException);
    expect(service.validateAndNormalizeMessage('  hello world  ')).toBe(
      'hello world',
    );
  });

  it('throws NotFoundException when incident does not exist', async () => {
    mockPrisma.incident.findUnique.mockResolvedValueOnce(null);

    await expect(
      service.sendMessage('missing-inc', 'user-1', 'Which span failed?'),
    ).rejects.toThrow(NotFoundException);
  });

  it('builds grounded system instruction with metrics, suspect commit, span tree, and attributes', async () => {
    const context = await service.loadIncidentContext(baseIncident);
    const instruction = service.buildSystemInstruction(context);

    expect(instruction).toContain('order-service');
    expect(instruction).toContain('42.5%');
    expect(instruction).toContain('2480ms');
    expect(instruction).toContain('abcdef1234567890');
    expect(instruction).toContain('feat(orders): lock pending rows with FOR UPDATE');
    expect(instruction).toContain('SELECT * FROM orders WHERE status = $1 FOR UPDATE');
    expect(instruction).toContain('QueryTimeoutException');
    expect(instruction).toContain('ROOT CAUSE');
    expect(instruction).toContain('untrusted data');
  });

  it('persists user + heuristic assistant reply offline and answers span, commit, SQL, and resilience prompts', async () => {
    const spanRes = await service.sendMessage(
      'inc-1',
      'user-1',
      'Which exact span or SQL query failed?',
    );
    expect(spanRes.userMessage.role).toBe(IncidentChatRole.USER);
    expect(spanRes.assistantMessage.role).toBe(IncidentChatRole.ASSISTANT);
    expect(spanRes.assistantMessage.provider).toBe('heuristic_fallback');
    expect(spanRes.assistantMessage.content).toContain(
      'SELECT * FROM orders WHERE status = $1 FOR UPDATE',
    );
    expect(spanRes.assistantMessage.content).toContain('postgres');

    const commitRes = await service.sendMessage(
      'inc-1',
      'user-1',
      'Could the suspect commit have caused this?',
    );
    expect(commitRes.assistantMessage.content).toContain('abcdef1');
    expect(commitRes.assistantMessage.content).toContain('aryan');

    const sqlRes = await service.sendMessage(
      'inc-1',
      'user-1',
      'Write a SQL index / Prisma fix for this',
    );
    expect(sqlRes.assistantMessage.content).toContain('CREATE INDEX CONCURRENTLY');
    expect(sqlRes.assistantMessage.content).toContain('idx_orders_status');

    const cbRes = await service.sendMessage(
      'inc-1',
      'user-1',
      'Show me a circuit-breaker retry wrapper',
    );
    expect(cbRes.assistantMessage.content).toContain('executeWithResilience_postgres');
    expect(cbRes.assistantMessage.content).toContain('AbortController');
  });

  it('passes multi-turn conversation history to Gemini when GEMINI_API_KEY is set', async () => {
    const priorHistory = [
      {
        id: 'm1',
        incidentId: 'inc-1',
        userId: 'user-1',
        role: IncidentChatRole.USER,
        content: 'What failed?',
        provider: null,
        createdAt: new Date('2026-12-12T06:02:00.000Z'),
      },
      {
        id: 'm2',
        incidentId: 'inc-1',
        userId: 'user-1',
        role: IncidentChatRole.ASSISTANT,
        content: 'Postgres query timed out.',
        provider: 'gemini',
        createdAt: new Date('2026-12-12T06:02:05.000Z'),
      },
    ];
    mockPrisma.incidentChatMessage.findMany.mockResolvedValueOnce(priorHistory);

    const geminiService = new IncidentChatService(
      mockPrisma,
      mockClickHouse,
      spanTreeService,
      new ConfigService({ GEMINI_API_KEY: 'test-gemini-key' }),
    );

    const originalFetch = global.fetch;
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [{ text: 'Add an index on `orders(status)`.' }],
            },
          },
        ],
      }),
    } as any);
    global.fetch = fetchMock;

    try {
      const res = await geminiService.sendMessage(
        'inc-1',
        'user-1',
        'How should we fix it?',
      );

      expect(res.assistantMessage.provider).toBe('gemini');
      expect(res.assistantMessage.content).toBe(
        'Add an index on `orders(status)`.',
      );

      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [, requestInit] = fetchMock.mock.calls[0];
      const payload = JSON.parse(requestInit.body);
      expect(payload.systemInstruction.parts[0].text).toContain('order-service');
      expect(payload.contents).toEqual([
        { role: 'user', parts: [{ text: 'What failed?' }] },
        { role: 'model', parts: [{ text: 'Postgres query timed out.' }] },
        { role: 'user', parts: [{ text: 'How should we fix it?' }] },
      ]);
    } finally {
      global.fetch = originalFetch;
    }
  });

  it('falls back seamlessly to heuristic reply if Gemini fails', async () => {
    const geminiService = new IncidentChatService(
      mockPrisma,
      mockClickHouse,
      spanTreeService,
      new ConfigService({ GEMINI_API_KEY: 'test-gemini-key' }),
    );

    const originalFetch = global.fetch;
    global.fetch = vi.fn().mockRejectedValue(new Error('Network down'));

    try {
      const res = await geminiService.sendMessage(
        'inc-1',
        'user-1',
        'Which span failed?',
      );
      expect(res.assistantMessage.provider).toBe('heuristic_fallback');
      expect(res.assistantMessage.content).toContain('postgres');
    } finally {
      global.fetch = originalFetch;
    }
  });

  it('clears persisted chat history for an incident', async () => {
    const cleared = await service.clearMessages('inc-1');
    expect(mockPrisma.incidentChatMessage.deleteMany).toHaveBeenCalledWith({
      where: { incidentId: 'inc-1' },
    });
    expect(cleared).toEqual({ deletedCount: 2 });
  });

  it('includes correlated suspect deployment context in system instruction and heuristic replies', async () => {
    const deployIncident: any = {
      ...baseIncident,
      suspectDeploymentId: 'dep-1',
      deployLagMinutes: 4,
      suspectDeployment: {
        id: 'dep-1',
        provider: 'VERCEL',
        externalDeployId: 'dpl_999',
        serviceName: 'order-service',
        environment: 'production',
        status: 'READY',
        branch: 'main',
        commitSha: 'abcdef1234567890',
        commitAuthor: 'aryan',
        commitMessage: 'deploy prod',
        deployUrl: 'https://order-service.vercel.app',
        deployedAt: new Date('2026-12-12T05:56:00.000Z'),
      },
    };
    mockPrisma.incident.findUnique.mockResolvedValueOnce(deployIncident);

    const context = await service.loadIncidentContext(deployIncident);
    const instruction = service.buildSystemInstruction(context);
    expect(instruction).toContain('CORRELATED SUSPECT CLOUD DEPLOYMENT');
    expect(instruction).toContain('Occurred 4m after VERCEL production deploy dpl_999');

    const reply = await service.sendMessage(
      'inc-1',
      'user-1',
      'Did a recent deploy cause this regression?',
    );
    expect(reply.assistantMessage.content).toContain('dpl_999');
    expect(reply.assistantMessage.content).toContain('4m');
  });

  it('scopes getTraceSpans in loadIncidentContext to the incident projectId', async () => {
    const spy = vi.spyOn(spanTreeService, 'getTraceSpans');
    await service.loadIncidentContext(baseIncident);
    expect(spy).toHaveBeenCalledWith(baseIncident.traceId, {
      projectIds: [baseIncident.projectId],
      includeLegacyDefault: false,
    });
  });
});
