import { DeployConnection, DeployProvider } from '@prisma/client';
import {
  ParsedDeploymentEvent,
  RenderSignatureHeaders,
} from '../deploy-webhook.util';

export interface DeployWebhookHeaders {
  vercelSignature?: string;
  renderHeaders?: RenderSignatureHeaders;
}

/**
 * Strategy interface for deployment providers (Vercel, Render, Custom CI/CD).
 * Adding a new provider only requires implementing this interface and registering it
 * with `DeployProviderRegistry` (Open/Closed Principle).
 */
export interface DeployProviderAdapter {
  readonly provider: DeployProvider;
  readonly supportsApiSync: boolean;

  buildWebhookUrl(apiBaseUrl: string, webhookPublicId: string): string;

  buildSimulatedDeployment(
    conn: DeployConnection,
    shortRand: string,
    fakeSha: string,
    now: Date,
  ): ParsedDeploymentEvent;

  verifyWebhookSignature?(
    rawBody: Buffer | string,
    headers: DeployWebhookHeaders,
    secret: string,
  ): boolean;

  parseWebhookPayload?(
    parsedBody: any,
    displayName: string,
  ): ParsedDeploymentEvent;

  canBackgroundSync?(conn: DeployConnection): boolean;

  prepareSyncToken?(
    conn: DeployConnection,
    currentToken: string,
  ): Promise<string>;

  fetchDeployments?(
    conn: DeployConnection,
    apiToken: string,
  ): Promise<ParsedDeploymentEvent[]>;
}
