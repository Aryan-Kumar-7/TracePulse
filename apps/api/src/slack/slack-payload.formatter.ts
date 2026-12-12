import { NotificationEvent } from '../notifications/notifications.types';

export interface SlackWebhookPayload {
  text: string;
  blocks: Record<string, any>[];
}

function nonEmpty(value: string | undefined | null, fallback: string): string {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  return trimmed.length > 0 ? trimmed : fallback;
}

function sanitizeSummary(raw: string, maxLength = 500): string {
  const cleaned = raw
    .replace(/^#+\s*/gm, '')
    .replace(/\r\n/g, '\n')
    .trim();
  if (!cleaned) return 'No summary provided.';
  return cleaned.length > maxLength
    ? `${cleaned.slice(0, maxLength - 3)}...`
    : cleaned;
}

/**
 * Formats a normalized NotificationEvent into an official Slack Incoming Webhook
 * payload with both a plain-text fallback (`text`) and Block Kit `blocks`.
 */
export function formatSlackMessage(
  event: NotificationEvent,
): SlackWebhookPayload {
  const projectName = nonEmpty(event.projectName, 'TracePulse Project');
  const summaryText = sanitizeSummary(event.summary);

  if (event.eventType === 'TEST') {
    const blocks: Record<string, any>[] = [
      {
        type: 'header',
        text: {
          type: 'plain_text',
          text: `TracePulse Connected: ${projectName}`.slice(0, 150),
          emoji: true,
        },
      },
      {
        type: 'section',
        text: {
          type: 'mrkdwn',
          text: summaryText,
        },
      },
      {
        type: 'context',
        elements: [
          {
            type: 'mrkdwn',
            text: `Test ping sent at ${nonEmpty(event.timestamp, new Date().toISOString())}`,
          },
        ],
      },
    ];

    if (event.incidentUrl) {
      blocks.push({
        type: 'actions',
        elements: [
          {
            type: 'button',
            text: {
              type: 'plain_text',
              text: 'Open TracePulse Incidents',
              emoji: true,
            },
            url: event.incidentUrl,
          },
        ],
      });
    }

    return {
      text: `[TracePulse] Slack integration connected for ${projectName}`,
      blocks,
    };
  }

  const isResolved = event.eventType === 'INCIDENT_RESOLVED';
  const statusLabel = isResolved
    ? 'RESOLVED'
    : `${event.severity} INCIDENT`;
  const serviceName = nonEmpty(event.serviceName, 'unknown-service');
  const headerText = `${isResolved ? '✅' : '🚨'} [${statusLabel}] ${serviceName}`.slice(
    0,
    150,
  );

  const fields: Record<string, any>[] = [
    {
      type: 'mrkdwn',
      text: `*Project:*\n${projectName}`,
    },
    {
      type: 'mrkdwn',
      text: `*Service:*\n\`${serviceName}\``,
    },
  ];

  if (typeof event.errorRate === 'number') {
    fields.push({
      type: 'mrkdwn',
      text: `*Error Rate:*\n${event.errorRate.toFixed(2)}%`,
    });
  }

  if (typeof event.p99LatencyMs === 'number') {
    fields.push({
      type: 'mrkdwn',
      text: `*P99 Latency:*\n${Math.round(event.p99LatencyMs)}ms`,
    });
  }

  const blocks: Record<string, any>[] = [
    {
      type: 'header',
      text: {
        type: 'plain_text',
        text: headerText,
        emoji: true,
      },
    },
    {
      type: 'section',
      fields,
    },
    {
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: `*Summary:*\n${summaryText}`,
      },
    },
  ];

  if (event.suspectCommit?.sha) {
    const shortSha = event.suspectCommit.sha.slice(0, 7);
    const commitMsg = nonEmpty(event.suspectCommit.message, 'Commit correlated');
    const commitAuthor = nonEmpty(event.suspectCommit.author, 'unknown');
    const shaDisplay = event.suspectCommit.url
      ? `<${event.suspectCommit.url}|\`${shortSha}\`>`
      : `\`${shortSha}\``;

    blocks.push({
      type: 'context',
      elements: [
        {
          type: 'mrkdwn',
          text: `*Suspect Commit:* ${shaDisplay} — "${commitMsg.slice(0, 120)}" by ${commitAuthor}`,
        },
      ],
    });
  }

  if (event.suspectDeployment?.externalDeployId) {
    const dep = event.suspectDeployment;
    const lagText =
      typeof dep.lagMinutes === 'number' ? `${dep.lagMinutes}m after ` : '';
    const deployRef = dep.deployUrl
      ? `<${dep.deployUrl}|\`${dep.externalDeployId}\`>`
      : `\`${dep.externalDeployId}\``;
    const branchText = dep.branch ? ` on \`${dep.branch}\`` : '';
    const authorText = dep.commitAuthor ? ` by ${dep.commitAuthor}` : '';

    blocks.push({
      type: 'context',
      elements: [
        {
          type: 'mrkdwn',
          text: `*Suspect Deployment:* Occurred ${lagText}${dep.provider} ${dep.environment} deploy ${deployRef}${branchText}${authorText}`,
        },
      ],
    });
  }

  const actionElements: Record<string, any>[] = [];
  if (event.incidentUrl) {
    actionElements.push({
      type: 'button',
      text: {
        type: 'plain_text',
        text: 'View Incident',
        emoji: true,
      },
      style: isResolved ? undefined : 'danger',
      url: event.incidentUrl,
    });
  }
  if (event.traceUrl) {
    actionElements.push({
      type: 'button',
      text: {
        type: 'plain_text',
        text: 'Inspect Trace',
        emoji: true,
      },
      url: event.traceUrl,
    });
  }

  if (actionElements.length > 0) {
    blocks.push({
      type: 'actions',
      elements: actionElements,
    });
  }

  return {
    text: `[${statusLabel}] ${serviceName}: ${summaryText}`,
    blocks,
  };
}
