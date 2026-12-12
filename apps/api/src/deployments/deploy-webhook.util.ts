import * as crypto from 'crypto';
import { DeployStatus } from '@prisma/client';

export interface ParsedDeploymentEvent {
  externalDeployId: string;
  serviceName: string;
  environment: string;
  status: DeployStatus;
  commitSha?: string | null;
  commitMessage?: string | null;
  commitAuthor?: string | null;
  branch?: string | null;
  deployUrl?: string | null;
  deployedAt: Date;
  metadata?: Record<string, unknown>;
}

export interface RenderSignatureHeaders {
  webhookSignature?: string;
  renderSignature?: string;
  webhookId?: string;
  webhookTimestamp?: string;
}

export function generateWebhookPublicId(): string {
  return `wh_${crypto.randomBytes(16).toString('hex')}`;
}

export function generateWebhookSecret(): string {
  return `tp_whsec_${crypto.randomBytes(24).toString('hex')}`;
}

export function maskSecretValue(plainValue: string): string {
  const trimmed = plainValue.trim();
  if (trimmed.length <= 4) {
    return '••••';
  }
  const suffix = trimmed.slice(-4);
  if (trimmed.length > 12) {
    return `${trimmed.slice(0, 6)}••••${suffix}`;
  }
  return `••••${suffix}`;
}

function timingSafeEqualString(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

function normalizeUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

function normalizeDate(raw: unknown): Date {
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return raw;
  }
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const ms = raw > 1e12 ? raw : raw * 1000;
    const d = new Date(ms);
    if (!Number.isNaN(d.getTime())) return d;
  }
  if (typeof raw === 'string' && raw.trim()) {
    const num = Number(raw);
    if (Number.isFinite(num) && /^\d+$/.test(raw.trim())) {
      const ms = num > 1e12 ? num : num * 1000;
      const d = new Date(ms);
      if (!Number.isNaN(d.getTime())) return d;
    }
    const d = new Date(raw);
    if (!Number.isNaN(d.getTime())) return d;
  }
  return new Date();
}

function normalizeEnvironment(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) {
    return 'production';
  }
  const lower = raw.trim().toLowerCase();
  if (lower === 'prod' || lower === 'production') return 'production';
  if (lower === 'staging' || lower === 'stage') return 'staging';
  if (lower === 'preview' || lower === 'pr' || lower === 'development') {
    return 'preview';
  }
  return lower.slice(0, 32);
}

/**
 * Verifies Vercel's `x-vercel-signature` header using HMAC-SHA1 over the raw request body.
 */
export function verifyVercelSignature(
  rawBody: Buffer | string,
  signatureHeader: string | undefined,
  secret: string,
): boolean {
  if (!signatureHeader || !secret) {
    return false;
  }

  const normalizedHeader = signatureHeader
    .trim()
    .replace(/^sha1=/i, '')
    .toLowerCase();
  if (!/^[a-f0-9]{40}$/.test(normalizedHeader)) {
    return false;
  }

  const expected = crypto
    .createHmac('sha1', secret)
    .update(rawBody)
    .digest('hex')
    .toLowerCase();

  return timingSafeEqualString(normalizedHeader, expected);
}

function decodeSvixOrRawSecret(secret: string): Buffer {
  if (secret.startsWith('whsec_')) {
    return Buffer.from(secret.slice('whsec_'.length), 'base64');
  }
  return Buffer.from(secret, 'utf8');
}

/**
 * Verifies Render webhook signatures.
 * Supports both Render's Svix `webhook-signature` (`v1,<base64>` with `webhook-id` & `webhook-timestamp`)
 * and direct HMAC-SHA256 `render-signature` / `x-render-signature` headers over raw body.
 */
export function verifyRenderSignature(
  rawBody: Buffer | string,
  headers: RenderSignatureHeaders,
  secret: string,
  nowMs = Date.now(),
): boolean {
  if (!secret) {
    return false;
  }

  // 1. Check `render-signature` (direct HMAC-SHA256 hex over rawBody)
  if (headers.renderSignature) {
    const normalized = headers.renderSignature
      .trim()
      .replace(/^sha256=/i, '')
      .toLowerCase();
    if (/^[a-f0-9]{64}$/.test(normalized)) {
      const expectedHex = crypto
        .createHmac('sha256', secret)
        .update(rawBody)
        .digest('hex')
        .toLowerCase();
      if (timingSafeEqualString(normalized, expectedHex)) {
        return true;
      }
    }
  }

  // 2. Check Svix-style `webhook-signature`
  if (headers.webhookSignature) {
    const rawStr = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : rawBody;
    const keyBytes = decodeSvixOrRawSecret(secret);

    let signedContent = rawStr;
    if (headers.webhookId && headers.webhookTimestamp) {
      const tsSeconds = Number(headers.webhookTimestamp);
      if (!Number.isFinite(tsSeconds)) {
        return false;
      }
      // Reject replay timestamps outside ±5 minutes window
      if (Math.abs(nowMs / 1000 - tsSeconds) > 300) {
        return false;
      }
      signedContent = `${headers.webhookId}.${headers.webhookTimestamp}.${rawStr}`;
    }

    const expectedBase64 = crypto
      .createHmac('sha256', keyBytes)
      .update(signedContent, 'utf8')
      .digest('base64');
    const expectedHex = crypto
      .createHmac('sha256', secret)
      .update(signedContent, 'utf8')
      .digest('hex')
      .toLowerCase();

    const parts = headers.webhookSignature.trim().split(/\s+/);
    for (const part of parts) {
      if (part.startsWith('v1,')) {
        const sig = part.slice(3).trim();
        if (
          timingSafeEqualString(sig, expectedBase64) ||
          timingSafeEqualString(sig.toLowerCase(), expectedHex)
        ) {
          return true;
        }
      } else {
        const cleaned = part.replace(/^sha256=/i, '').trim();
        if (
          timingSafeEqualString(cleaned, expectedBase64) ||
          timingSafeEqualString(cleaned.toLowerCase(), expectedHex)
        ) {
          return true;
        }
      }
    }
  }

  return false;
}

function mapVercelStatus(eventType?: string, readyState?: string): DeployStatus {
  const type = (eventType || '').toLowerCase();
  const state = (readyState || '').toUpperCase();

  if (
    type === 'deployment.succeeded' ||
    type === 'deployment.ready' ||
    type === 'deployment.promoted' ||
    state === 'READY'
  ) {
    return DeployStatus.READY;
  }
  if (type === 'deployment.error' || state === 'ERROR' || state === 'FAILED') {
    return DeployStatus.FAILED;
  }
  if (type === 'deployment.canceled' || state === 'CANCELED' || state === 'CANCELLED') {
    return DeployStatus.CANCELED;
  }
  return DeployStatus.BUILDING;
}

/**
 * Parses a Vercel webhook payload into a normalized deployment event.
 */
export function parseVercelWebhookPayload(
  payload: any,
  fallbackServiceName = 'vercel-app',
): ParsedDeploymentEvent {
  const eventType = typeof payload?.type === 'string' ? payload.type : '';
  const inner = payload?.payload || payload || {};
  const deployment = inner.deployment || inner;
  const meta = deployment?.meta || inner?.meta || {};

  const externalDeployId =
    deployment?.id ||
    inner?.id ||
    payload?.id ||
    `vercel_${Date.now()}`;

  const serviceName =
    deployment?.name ||
    inner?.name ||
    inner?.project?.name ||
    fallbackServiceName;

  const target = inner?.target ?? deployment?.target;
  const environment = normalizeEnvironment(
    target || (deployment?.meta?.githubCommitRef === 'main' ? 'production' : 'preview'),
  );

  const status = mapVercelStatus(
    eventType,
    deployment?.readyState || deployment?.state || inner?.readyState,
  );

  const commitSha =
    meta?.githubCommitSha ||
    meta?.gitlabCommitSha ||
    meta?.bitbucketCommitSha ||
    meta?.gitCommitSha ||
    deployment?.gitSource?.sha ||
    null;

  const commitMessage =
    meta?.githubCommitMessage ||
    meta?.gitlabCommitMessage ||
    meta?.bitbucketCommitMessage ||
    meta?.gitCommitMessage ||
    null;

  const commitAuthor =
    meta?.githubCommitAuthorName ||
    meta?.githubCommitAuthorLogin ||
    meta?.gitlabCommitAuthorName ||
    meta?.gitCommitAuthorName ||
    null;

  const branch =
    meta?.githubCommitRef ||
    meta?.gitlabCommitRef ||
    meta?.bitbucketCommitRef ||
    meta?.gitCommitRef ||
    deployment?.gitSource?.ref ||
    null;

  const deployUrl = normalizeUrl(
    deployment?.url ||
      inner?.url ||
      inner?.links?.deployment ||
      deployment?.inspectorUrl,
  );

  const deployedAt = normalizeDate(
    deployment?.ready ||
      deployment?.createdAt ||
      payload?.createdAt ||
      inner?.createdAt,
  );

  return {
    externalDeployId: String(externalDeployId),
    serviceName: String(serviceName),
    environment,
    status,
    commitSha: commitSha ? String(commitSha) : null,
    commitMessage: commitMessage ? String(commitMessage).slice(0, 500) : null,
    commitAuthor: commitAuthor ? String(commitAuthor) : null,
    branch: branch ? String(branch) : null,
    deployUrl,
    deployedAt,
    metadata: {
      eventType: eventType || 'deployment',
      region: deployment?.regions?.[0] || inner?.regions?.[0] || undefined,
      vercelProjectId: inner?.project?.id || deployment?.projectId || undefined,
    },
  };
}

function mapRenderStatus(eventType?: string, deployStatus?: string): DeployStatus {
  const type = (eventType || '').toLowerCase();
  const status = (deployStatus || '').toLowerCase();

  if (
    type === 'deploy_live' ||
    status === 'live' ||
    status === 'succeeded' ||
    status === 'ready'
  ) {
    return DeployStatus.READY;
  }

  if (
    status === 'canceled' ||
    status === 'cancelled' ||
    status === 'deactivated'
  ) {
    return DeployStatus.CANCELED;
  }

  if (
    status.includes('failed') ||
    status === 'error' ||
    status === 'timed_out'
  ) {
    return DeployStatus.FAILED;
  }

  if (
    type === 'deploy_ended' ||
    type === 'build_ended'
  ) {
    // If Render sent deploy_ended/build_ended without an explicit failure/cancel status, treat live/empty as READY
    if (!status || status === 'live' || status === 'succeeded') {
      return DeployStatus.READY;
    }
    return DeployStatus.FAILED;
  }

  if (type === 'deploy_started' || status.includes('in_progress') || status === 'created' || status === 'queued') {
    return DeployStatus.BUILDING;
  }

  return DeployStatus.BUILDING;
}

/**
 * Parses a Render webhook payload (v2 event format or legacy deploy webhook) into a normalized deployment event.
 */
export function parseRenderWebhookPayload(
  payload: any,
  fallbackServiceName = 'render-service',
): ParsedDeploymentEvent {
  const eventType =
    (typeof payload?.type === 'string' && payload.type) ||
    (typeof payload?.event === 'string' && payload.event) ||
    '';

  const data = payload?.data || payload?.deploy || payload || {};
  const service = payload?.service || data?.service || {};
  const commit = data?.commit || payload?.commit || {};

  const externalDeployId =
    data?.id ||
    payload?.deployId ||
    payload?.id ||
    `render_${Date.now()}`;

  const serviceName =
    data?.serviceName ||
    service?.name ||
    data?.serviceId ||
    fallbackServiceName;

  const environment = normalizeEnvironment(
    data?.environment || service?.environment || 'production',
  );

  const status = mapRenderStatus(eventType, data?.status);

  const commitSha = commit?.id || commit?.sha || data?.commitId || null;
  const commitMessage = commit?.message || data?.commitMessage || null;
  const commitAuthor =
    commit?.author?.name ||
    commit?.author ||
    data?.trigger?.user?.name ||
    data?.trigger?.user?.email ||
    null;
  const branch = data?.branch || commit?.branch || service?.branch || null;
  const deployUrl = normalizeUrl(
    data?.url ||
      data?.serviceUrl ||
      service?.serviceDetails?.url ||
      service?.url,
  );
  const deployedAt = normalizeDate(
    data?.finishedAt ||
      data?.updatedAt ||
      data?.createdAt ||
      payload?.timestamp,
  );

  return {
    externalDeployId: String(externalDeployId),
    serviceName: String(serviceName),
    environment,
    status,
    commitSha: commitSha ? String(commitSha) : null,
    commitMessage: commitMessage ? String(commitMessage).slice(0, 500) : null,
    commitAuthor: commitAuthor ? String(commitAuthor) : null,
    branch: branch ? String(branch) : null,
    deployUrl,
    deployedAt,
    metadata: {
      eventType: eventType || 'deploy',
      renderServiceId: data?.serviceId || service?.id || undefined,
      rawStatus: data?.status || undefined,
    },
  };
}

/**
 * Maps an item from Vercel REST API `GET /v6/deployments`.
 */
export function mapVercelApiDeployment(
  raw: any,
  fallbackServiceName = 'vercel-app',
): ParsedDeploymentEvent {
  const meta = raw?.meta || {};
  return {
    externalDeployId: String(raw?.uid || raw?.id || `vercel_${Date.now()}`),
    serviceName: String(raw?.name || fallbackServiceName),
    environment: normalizeEnvironment(raw?.target || 'preview'),
    status: mapVercelStatus(undefined, raw?.readyState || raw?.state),
    commitSha:
      meta?.githubCommitSha ||
      meta?.gitlabCommitSha ||
      meta?.gitCommitSha ||
      null,
    commitMessage:
      meta?.githubCommitMessage ||
      meta?.gitlabCommitMessage ||
      meta?.gitCommitMessage ||
      null,
    commitAuthor:
      meta?.githubCommitAuthorName ||
      meta?.githubCommitAuthorLogin ||
      raw?.creator?.username ||
      raw?.creator?.email ||
      null,
    branch:
      meta?.githubCommitRef ||
      meta?.gitlabCommitRef ||
      meta?.gitCommitRef ||
      null,
    deployUrl: normalizeUrl(raw?.url || raw?.inspectorUrl),
    deployedAt: normalizeDate(raw?.ready || raw?.created || raw?.createdAt),
    metadata: {
      source: 'vercel_api_sync',
      vercelProjectId: raw?.projectId || undefined,
      readyState: raw?.readyState || raw?.state || undefined,
    },
  };
}

/**
 * Maps an item from Render REST API `GET /v1/services/:id/deploys`.
 */
export function mapRenderApiDeploy(
  raw: any,
  serviceName: string,
  serviceUrl?: string | null,
): ParsedDeploymentEvent {
  const deploy = raw?.deploy || raw || {};
  const commit = deploy?.commit || {};

  return {
    externalDeployId: String(deploy?.id || `render_${Date.now()}`),
    serviceName,
    environment: 'production',
    status: mapRenderStatus(undefined, deploy?.status),
    commitSha: commit?.id ? String(commit.id) : null,
    commitMessage: commit?.message ? String(commit.message).slice(0, 500) : null,
    commitAuthor: commit?.author || null,
    branch: deploy?.branch || null,
    deployUrl: normalizeUrl(serviceUrl),
    deployedAt: normalizeDate(
      deploy?.finishedAt || deploy?.updatedAt || deploy?.createdAt,
    ),
    metadata: {
      source: 'render_api_sync',
      trigger: deploy?.trigger || undefined,
      rawStatus: deploy?.status || undefined,
    },
  };
}
