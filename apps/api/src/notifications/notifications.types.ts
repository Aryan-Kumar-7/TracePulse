import type { AlertSeverity, NotificationChannelType } from '@prisma/client';

export type NotificationEventType =
  | 'INCIDENT_OPENED'
  | 'INCIDENT_RESOLVED'
  | 'TEST';

export type NotificationSeverity = 'P1' | 'P2' | 'P3';

export interface NotificationSuspectCommit {
  sha: string;
  message?: string | null;
  author?: string | null;
  url?: string | null;
}

export interface NotificationSuspectDeployment {
  provider: string;
  externalDeployId: string;
  serviceName: string;
  environment: string;
  branch?: string | null;
  commitAuthor?: string | null;
  deployUrl?: string | null;
  lagMinutes?: number | null;
}

export interface NotificationEvent {
  eventType: NotificationEventType;
  severity: NotificationSeverity;
  title: string;
  summary: string;
  projectId: string;
  projectName?: string;
  serviceName?: string;
  incidentId?: string;
  errorRate?: number;
  p99LatencyMs?: number;
  traceId?: string | null;
  suspectCommit?: NotificationSuspectCommit | null;
  suspectDeployment?: NotificationSuspectDeployment | null;
  incidentUrl?: string;
  traceUrl?: string;
  timestamp?: string;
  slackMessageRefs?: Record<string, string> | null;
}

export interface NotificationDeliveryTarget {
  webhookUrl?: string | null;
  botToken?: string | null;
  channelId?: string | null;
  threadTs?: string | null;
}

export interface ProviderSendResult {
  messageTs?: string;
  channelId?: string;
}

export interface NotificationProvider {
  readonly type: NotificationChannelType;
  send(
    target: NotificationDeliveryTarget,
    event: NotificationEvent,
  ): Promise<ProviderSendResult | void>;
}

export interface NotificationDeliveryResult {
  channelId: string;
  type: NotificationChannelType;
  success: boolean;
  deliveredAt: string;
  error?: string;
  externalMessageTs?: string;
  externalChannelId?: string;
}

export interface NotificationChannelView {
  id: string;
  projectId: string;
  type: NotificationChannelType;
  deliveryMode: 'OAUTH_BOT' | 'WEBHOOK';
  name: string;
  webhookUrlMasked: string | null;
  slackChannelId: string | null;
  slackChannelName: string | null;
  isEnabled: boolean;
  minSeverity: AlertSeverity;
  alertOnOpen: boolean;
  alertOnResolve: boolean;
  lastTriggeredAt: Date | null;
  lastError: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface TestNotificationChannelResponse {
  success: boolean;
  testedAt: string;
  error?: string;
  channel: NotificationChannelView;
}
