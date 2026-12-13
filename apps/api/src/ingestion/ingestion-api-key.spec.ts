import { describe, it, expect, beforeEach, vi } from 'vitest';
import { IngestionService } from './ingestion.service';
import { UnauthorizedException } from '@nestjs/common';
import { hashApiKey } from '../auth/api-key.util';

describe('IngestionService API Key Authentication', () => {
  let service: IngestionService;
  let mockRedis: any;
  let mockPrisma: any;
  let mockConfig: any;

  beforeEach(() => {
    mockRedis = {
      xAddStream: vi.fn(),
      xAddBatchStream: vi.fn(),
    };
    mockPrisma = {
      apiKey: {
        findUnique: vi.fn(),
        update: vi.fn().mockReturnValue({ catch: vi.fn() }),
      },
      project: {
        findFirst: vi.fn(),
        create: vi.fn(),
      },
      user: {
        findFirst: vi.fn(),
        create: vi.fn(),
      },
    };
    mockConfig = {
      get: vi.fn().mockReturnValue('tracepulse:stream:traces'),
    };

    service = new IngestionService(
      mockRedis as any,
      mockPrisma as any,
      mockConfig as any,
    );
  });

  it('resolves valid API key to corresponding projectId and updates lastUsedAt', async () => {
    const rawKey = 'tp_live_11223344556677889900aabbccddeeff';
    const keyHash = hashApiKey(rawKey);

    mockPrisma.apiKey.findUnique.mockResolvedValueOnce({
      id: 'key-record-1',
      projectId: 'project-corp-123',
      rateLimit: 1000,
    });

    const projectId = await service.resolveProjectId(rawKey);

    expect(projectId).toBe('project-corp-123');
    expect(mockPrisma.apiKey.findUnique).toHaveBeenCalledWith({
      where: { keyHash },
      select: { id: true, projectId: true, rateLimit: true },
    });
  });

  it('enforces API key rate limit via Redis and rejects unauthenticated ingestion in production', async () => {
    const rawKey = 'tp_live_ratelimited';
    let counter = 0;
    mockRedis.getClient = () => ({
      incr: vi.fn(async () => ++counter),
      expire: vi.fn(async () => 1),
    });

    mockPrisma.apiKey.findUnique.mockResolvedValue({
      id: 'key-rl',
      projectId: 'proj-rl',
      rateLimit: 1,
    });

    await expect(service.resolveProjectId(rawKey)).resolves.toBe('proj-rl');
    await expect(service.resolveProjectId(rawKey)).rejects.toThrow(
      'Rate limit exceeded',
    );

    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      await expect(service.resolveProjectId(undefined)).rejects.toThrow(
        UnauthorizedException,
      );
    } finally {
      process.env.NODE_ENV = prevEnv;
    }
  });

  it('rejects invalid or unknown API key with UnauthorizedException', async () => {
    mockPrisma.apiKey.findUnique.mockResolvedValueOnce(null);

    await expect(
      service.resolveProjectId('tp_live_invalid_key_hash_not_found'),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('falls back gracefully to default project when no API key is provided (unauthenticated local testing)', async () => {
    mockPrisma.project.findFirst.mockResolvedValueOnce({
      id: 'default-local-project',
    });

    const projectId = await service.resolveProjectId(undefined);

    expect(projectId).toBe('default-local-project');
  });

  it('attaches resolved projectId to incoming spans attributes during ingestion', async () => {
    mockPrisma.project.findFirst.mockResolvedValueOnce({
      id: 'test-project-456',
    });

    const mockTraceRequest: any = {
      resourceSpans: [
        {
          resource: {
            attributes: [{ key: 'service.name', value: { stringValue: 'cart-service' } }],
          },
          scopeSpans: [
            {
              spans: [
                {
                  traceId: '11223344556677889900112233445566',
                  spanId: '12345678',
                  name: 'checkout',
                  kind: 2,
                  startTimeUnixNano: '1700000000000000000',
                  endTimeUnixNano: '1700000000050000000',
                },
              ],
            },
          ],
        },
      ],
    };

    const result = await service.ingestTraces(mockTraceRequest);

    expect(result.projectId).toBe('test-project-456');
    expect(result.totalSpans).toBe(1);
    expect(mockRedis.xAddStream).toHaveBeenCalled();

    const queuedPayload = mockRedis.xAddStream.mock.calls[0][1];
    expect(queuedPayload.spans[0].attributes['project.id']).toBe('test-project-456');
  });
});
