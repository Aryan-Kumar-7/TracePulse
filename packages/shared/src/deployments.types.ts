export type DeployProvider = 'RENDER' | 'VERCEL' | 'CUSTOM';

export type DeployStatus = 'BUILDING' | 'READY' | 'FAILED' | 'CANCELED';

export type DeployEnvironment = 'production' | 'preview' | 'staging' | string;

export interface SuspectDeploymentSummary {
  id: string;
  provider: DeployProvider;
  externalDeployId: string;
  serviceName: string;
  environment: DeployEnvironment;
  status: DeployStatus;
  commitSha?: string | null;
  commitMessage?: string | null;
  commitAuthor?: string | null;
  branch?: string | null;
  deployUrl?: string | null;
  deployedAt: string;
}

export interface DeploymentItem {
  id: string;
  projectId: string;
  connectionId?: string | null;
  provider: DeployProvider;
  externalDeployId: string;
  serviceName: string;
  environment: DeployEnvironment;
  status: DeployStatus;
  commitSha?: string | null;
  commitMessage?: string | null;
  commitAuthor?: string | null;
  branch?: string | null;
  deployUrl?: string | null;
  metadata?: Record<string, unknown> | null;
  deployedAt: string;
  createdAt: string;
}

export interface DeployConnectionView {
  id: string;
  projectId: string;
  provider: DeployProvider;
  displayName: string;
  webhookPublicId: string;
  webhookUrl: string;
  hasApiToken: boolean;
  apiTokenMasked: string | null;
  externalServiceId: string | null;
  isEnabled: boolean;
  lastWebhookAt: string | null;
  lastSyncedAt: string | null;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateDeployConnectionResponse {
  connection: DeployConnectionView;
  webhookSecret: string;
}

export interface RotateDeploySecretResponse {
  connection: DeployConnectionView;
  webhookSecret: string;
}

export interface RevealDeploySecretResponse {
  connectionId: string;
  webhookSecret: string;
}

export interface SyncDeploymentsResponse {
  connection: DeployConnectionView;
  syncedCount: number;
  deployments: DeploymentItem[];
}

export interface TestDeployConnectionResponse {
  connection: DeployConnectionView;
  deployment: DeploymentItem;
}

export interface VercelInstallationSummary {
  id: string;
  configurationId: string;
  teamId?: string | null;
  accountName: string;
}

export interface RenderInstallationSummary {
  id: string;
  ownerId: string;
  accountName: string;
}

export interface DiscoveredVercelProject {
  id: string;
  name: string;
  framework?: string | null;
  url?: string | null;
}

export interface DiscoveredRenderService {
  id: string;
  name: string;
  type?: string | null;
  branch?: string | null;
  url?: string | null;
}

export interface DeployIntegrationsStatus {
  isVercelOAuthConfigured: boolean;
  project: {
    id: string;
    name: string;
    slug: string;
    vercelInstallation?: VercelInstallationSummary | null;
    renderInstallation?: RenderInstallationSummary | null;
  } | null;
  connections: DeployConnectionView[];
}

