import { describe, it, expect, beforeEach, vi } from 'vitest';
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { AlertSeverity, NotificationChannelType } from '@prisma/client';
import { NotificationEngineService } from './notification-engine.service';
import {
  decryptWebhookUrl,
  encryptWebhookUrl,
  maskWebhookUrl,
} from './webhook-crypto.util';

describe('webhook-crypto.util', () => {
  it('encrypts, decrypts, and masks webhook URLs safely', () => {
    const raw =
      'https://hooks.slack.com/services/T01234567/B01234567/abcDEF1234567890';
    const encrypted = encryptWebhookUrl(raw, 'test-secret-key-32-chars-minimum');

    expect(encrypted).toMatch(/^enc:v1:/);
    expect(encrypted).not.toContain('abcDEF1234567890');
    expect(
      decryptWebhookUrl(encrypted, 'test-secret-key-32-chars-minimum'),
    ).toBe(raw);
    expect(maskWebhookUrl(raw)).toBe(
      'https://hooks.slack.com/services/••••/••••7890',
    );
  });
});

describe('NotificationEngineService', () => {
  let service: NotificationEngineService;
  let mockPrisma: any;
  let mockConfig: any;

  const sampleUrl =
    'https://hooks.slack.com/services/T01234567/B01234567/abcDEF1234567890';

  beforeEach(() => {
    mockPrisma = {
      project: {
        findUnique: vi.fn(),
        findFirst: vi.fn(),
      },
      notificationChannel: {
        findMany: vi.fn(),
        findUnique: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
      },
      incident: {
        updateMany: vi.fn(),
        update: vi.fn(),
      },
      inAppNotification: {
        create: vi.fn(),
        findMany: vi.fn(),
        findUnique: vi.fn(),
        count: vi.fn(),
        update: vi.fn(),
        updateMany: vi.fn(),
      },
    };
    mockConfig = {
      get: vi.fn().mockReturnValue('unit-test-secret-key-1234567890123456'),
    };
    service = new NotificationEngineService(mockPrisma, mockConfig);
  });

  it('enforces project ownership on createChannel and masks webhookUrl in response', async () => {
    mockPrisma.project.findUnique.mockResolvedValueOnce({
      id: 'proj-2',
      name: 'Other',
      slug: 'other',
      ownerId: 'user-2',
    });

    await expect(
      service.createChannel('user-1', {
        projectId: 'proj-2',
        type: NotificationChannelType.SLACK,
        name: '#alerts',
        webhookUrl: sampleUrl,
      }),
    ).rejects.toThrow(ForbiddenException);

    mockPrisma.project.findUnique.mockResolvedValueOnce({
      id: 'proj-1',
      name: 'Core',
      slug: 'core',
      ownerId: 'user-1',
    });
    mockPrisma.notificationChannel.create.mockImplementation(
      async ({ data }: any) => ({
        id: 'chan-1',
        ...data,
        lastTriggeredAt: null,
        lastError: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      }),
    );

    const view = await service.createChannel('user-1', {
      projectId: 'proj-1',
      type: NotificationChannelType.SLACK,
      name: '#alerts',
      webhookUrl: sampleUrl,
    });

    expect(mockPrisma.notificationChannel.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        webhookUrl: expect.stringMatching(/^enc:v1:/),
      }),
    });
    expect(view.webhookUrlMasked).toBe(
      'https://hooks.slack.com/services/••••/••••7890',
    );
    expect((view as any).webhookUrl).toBeUndefined();
  });

  it('filters channels by severity/trigger and isolates provider errors', async () => {
    const sendMock = vi
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('404: no_team'));

    service.registerProvider({
      type: NotificationChannelType.SLACK,
      send: sendMock,
    });

    const encrypted = encryptWebhookUrl(
      sampleUrl,
      'unit-test-secret-key-1234567890123456',
    );

    mockPrisma.notificationChannel.findMany.mockResolvedValue([
      {
        id: 'chan-p1-only',
        projectId: 'proj-1',
        type: NotificationChannelType.SLACK,
        name: '#sev1',
        webhookUrl: encrypted,
        isEnabled: true,
        minSeverity: AlertSeverity.P1,
        alertOnOpen: true,
        alertOnResolve: true,
      },
      {
        id: 'chan-all',
        projectId: 'proj-1',
        type: NotificationChannelType.SLACK,
        name: '#all',
        webhookUrl: encrypted,
        isEnabled: true,
        minSeverity: AlertSeverity.P3,
        alertOnOpen: true,
        alertOnResolve: true,
      },
      {
        id: 'chan-broken',
        projectId: 'proj-1',
        type: NotificationChannelType.SLACK,
        name: '#broken',
        webhookUrl: encrypted,
        isEnabled: true,
        minSeverity: AlertSeverity.P2,
        alertOnOpen: true,
        alertOnResolve: true,
      },
    ]);
    mockPrisma.notificationChannel.update.mockResolvedValue({});

    const results = await service.dispatchToProjectChannels('proj-1', {
      eventType: 'INCIDENT_OPENED',
      severity: 'P2',
      title: 'Latency spike',
      summary: 'P99 > 2000ms',
      projectId: 'proj-1',
    });

    // chan-p1-only skipped for P2 incident; chan-all succeeds; chan-broken fails gracefully
    expect(results).toHaveLength(2);
    expect(results[0].success).toBe(true);
    expect(results[1].success).toBe(false);
    expect(results[1].error).toBe('404: no_team');
  });

  it('throws NotFoundException when channel does not exist', async () => {
    mockPrisma.notificationChannel.findUnique.mockResolvedValue(null);
    await expect(
      service.testChannel('missing', 'user-1', NotificationChannelType.SLACK),
    ).rejects.toThrow(NotFoundException);
  });

  it('deduplicates incident open alerts using atomic alertDispatchedAt claim and persists in-app notification', async () => {
    const sendMock = vi.fn().mockResolvedValue(undefined);
    service.registerProvider({
      type: NotificationChannelType.SLACK,
      send: sendMock,
    });

    const encrypted = encryptWebhookUrl(
      sampleUrl,
      'unit-test-secret-key-1234567890123456',
    );

    mockPrisma.incident.updateMany
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 0 });
    mockPrisma.inAppNotification.create.mockResolvedValue({ id: 'notif-1' });
    mockPrisma.notificationChannel.findMany.mockResolvedValue([
      {
        id: 'chan-1',
        projectId: 'proj-1',
        type: NotificationChannelType.SLACK,
        name: '#incidents',
        webhookUrl: encrypted,
        isEnabled: true,
        minSeverity: AlertSeverity.P3,
        alertOnOpen: true,
        alertOnResolve: true,
      },
    ]);
    mockPrisma.notificationChannel.update.mockResolvedValue({});
    mockPrisma.incident.update.mockResolvedValue({});

    const incident = {
      id: 'inc-1',
      projectId: 'proj-1',
      serviceName: 'checkout-service',
      traceId: 'trace-1',
      errorRate: 30,
      p99LatencyMs: 2500,
      summary: 'High error rate on checkout',
      suspectCommitSha: null,
      suspectCommitMessage: null,
      suspectCommitAuthor: null,
      suspectCommitUrl: null,
      createdAt: new Date(),
      project: { id: 'proj-1', name: 'Core' },
    };

    const first = await service.dispatchIncidentOpenedAlert(incident, 'P1');
    const second = await service.dispatchIncidentOpenedAlert(incident, 'P1');

    expect(first.dispatched).toBe(true);
    expect(second.dispatched).toBe(false);
    expect(mockPrisma.inAppNotification.create).toHaveBeenCalledTimes(1);
    expect(sendMock).toHaveBeenCalledTimes(1);
  });

  it('enforces project ownership when marking an in-app notification as read', async () => {
    mockPrisma.inAppNotification.findUnique.mockResolvedValueOnce({
      id: 'notif-2',
      isRead: false,
      project: { id: 'proj-2', ownerId: 'user-2' },
    });

    await expect(
      service.markInAppNotificationRead('notif-2', 'user-1'),
    ).rejects.toThrow(ForbiddenException);

    mockPrisma.inAppNotification.findUnique.mockResolvedValueOnce({
      id: 'notif-1',
      isRead: false,
      project: { id: 'proj-1', ownerId: 'user-1' },
    });
    mockPrisma.inAppNotification.update.mockResolvedValueOnce({
      id: 'notif-1',
      isRead: true,
    });

    const updated = await service.markInAppNotificationRead('notif-1', 'user-1');
    expect(updated.isRead).toBe(true);
  });

  it('dispatches via OAuth bot token on open, saves slackMessageRefs, and replies in thread on resolve', async () => {
    const sendMock = vi.fn().mockResolvedValue({
      messageTs: '1700000000.111111',
      channelId: 'C_INC',
    });
    service.registerProvider({
      type: NotificationChannelType.SLACK,
      send: sendMock,
    });

    const encryptedBotToken = encryptWebhookUrl(
      'xoxb-workspace-bot',
      'unit-test-secret-key-1234567890123456',
    );

    mockPrisma.incident.updateMany.mockResolvedValue({ count: 1 });
    mockPrisma.inAppNotification.create.mockResolvedValue({ id: 'notif-3' });
    mockPrisma.notificationChannel.findMany.mockResolvedValue([
      {
        id: 'chan-oauth',
        projectId: 'proj-1',
        type: NotificationChannelType.SLACK,
        name: '#incidents',
        webhookUrl: null,
        slackChannelId: 'C_INC',
        slackChannelName: 'incidents',
        isEnabled: true,
        minSeverity: AlertSeverity.P3,
        alertOnOpen: true,
        alertOnResolve: true,
        project: {
          slackInstallation: { botToken: encryptedBotToken },
        },
      },
    ]);
    mockPrisma.notificationChannel.update.mockResolvedValue({});
    mockPrisma.incident.update.mockResolvedValue({});

    const incident = {
      id: 'inc-thread',
      projectId: 'proj-1',
      serviceName: 'checkout',
      traceId: null,
      errorRate: 25,
      p99LatencyMs: 2000,
      summary: 'DB pool exhausted',
      suspectCommitSha: null,
      suspectCommitMessage: null,
      suspectCommitAuthor: null,
      suspectCommitUrl: null,
      createdAt: new Date(),
      project: { id: 'proj-1', name: 'Core' },
    };

    await service.dispatchIncidentOpenedAlert(incident, 'P1');
    expect(sendMock).toHaveBeenCalledWith(
      expect.objectContaining({
        botToken: 'xoxb-workspace-bot',
        channelId: 'C_INC',
        threadTs: null,
      }),
      expect.objectContaining({ eventType: 'INCIDENT_OPENED' }),
    );
    expect(mockPrisma.incident.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'inc-thread' },
        data: expect.objectContaining({
          slackMessageRefs: { C_INC: '1700000000.111111' },
        }),
      }),
    );

    await service.dispatchIncidentResolvedAlert({
      ...incident,
      slackMessageRefs: { C_INC: '1700000000.111111' },
    });
    expect(sendMock).toHaveBeenLastCalledWith(
      expect.objectContaining({
        botToken: 'xoxb-workspace-bot',
        channelId: 'C_INC',
        threadTs: '1700000000.111111',
      }),
      expect.objectContaining({ eventType: 'INCIDENT_RESOLVED' }),
    );
  });

  it('rejects setting slackChannelId via updateChannel when Slack workspace is not connected', async () => {
    mockPrisma.notificationChannel.findUnique.mockResolvedValueOnce({
      id: 'chan-1',
      projectId: 'proj-1',
      type: NotificationChannelType.SLACK,
      project: {
        id: 'proj-1',
        name: 'Core',
        slug: 'core',
        ownerId: 'user-1',
        slackInstallation: null,
      },
    });

    await expect(
      service.updateChannel(
        'chan-1',
        'user-1',
        { slackChannelId: 'C_UNCONNECTED' },
        NotificationChannelType.SLACK,
      ),
    ).rejects.toThrow(BadRequestException);
    expect(mockPrisma.notificationChannel.update).not.toHaveBeenCalled();
  });
});
