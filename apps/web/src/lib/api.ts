import type {
  HealthResponse,
  Incident,
  RecentTraceItem,
  ServiceMetrics,
  TraceTreeResponse,
  GithubIntegrationStatus,
  GithubRepository,
  GithubCommitsResponse,
  User,
  ProjectItem,
  ApiKeyItem,
  NotificationChannelItem,
  TestNotificationChannelResult,
  AlertSeverity,
  IncidentStatus,
  InAppNotificationItem,
  InAppNotificationsResponse,
  SlackIntegrationStatus,
  SlackWorkspaceChannel,
  ServiceMapResponse,
  IncidentChatHistoryResponse,
  SendIncidentChatMessageResponse,
  ClearIncidentChatResponse,
  TraceSearchResponse,
  DeployProvider,
  DeploymentItem,
  DeployConnectionView,
  CreateDeployConnectionResponse,
  RotateDeploySecretResponse,
  RevealDeploySecretResponse,
  SyncDeploymentsResponse,
  TestDeployConnectionResponse,
  DeployIntegrationsStatus,
  DiscoveredVercelProject,
  DiscoveredRenderService,
} from './types';

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';

const NON_SESSION_401_PATHS = [
  '/v1/auth/login',
  '/v1/auth/register',
  '/v1/auth/github/token',
  '/v1/auth/github/link',
  '/v1/auth/me',
  '/v1/integrations/deployments/vercel/connect-token',
  '/v1/integrations/deployments/render/connect',
];

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

class ApiClient {
  private baseUrl: string;
  private unauthorizedHandler: (() => void) | null = null;

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
  }

  setUnauthorizedHandler(handler: (() => void) | null) {
    this.unauthorizedHandler = handler;
  }

  private shouldTriggerSessionExpiredRedirect(path: string): boolean {
    const normalizedPath = path.split('?')[0];
    return !NON_SESSION_401_PATHS.some((prefix) =>
      normalizedPath.startsWith(prefix),
    );
  }

  private async request<T>(path: string, options?: RequestInit): Promise<T> {
    const url = `${this.baseUrl}${path.startsWith('/') ? path : `/${path}`}`;
    try {
      const headers: Record<string, string> = {
        ...(options?.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(options?.headers as Record<string, string>),
      };

      const res = await fetch(url, {
        credentials: 'include',
        headers,
        ...options,
        // Disable aggressive caching for real-time telemetry
        cache: 'no-store',
      });

      if (!res.ok) {
        let errorMsg = `HTTP ${res.status}: ${res.statusText}`;
        try {
          const body = await res.json();
          if (body?.message) {
            errorMsg = Array.isArray(body.message)
              ? body.message.join(', ')
              : body.message;
          }
        } catch {
          // ignore json parse error
        }

        if (res.status === 401 && this.shouldTriggerSessionExpiredRedirect(path)) {
          if (this.unauthorizedHandler) {
            this.unauthorizedHandler();
          } else if (
            typeof window !== 'undefined' &&
            !window.location.pathname.startsWith('/login') &&
            !window.location.pathname.startsWith('/register')
          ) {
            window.location.replace('/login');
          }
        }

        throw new ApiError(res.status, errorMsg);
      }

      return (await res.json()) as T;
    } catch (err: any) {
      if (err.name === 'TypeError' && err.message?.includes('fetch')) {
        throw new Error(
          `Unable to connect to TracePulse API at ${this.baseUrl}. Is the NestJS gateway running?`,
        );
      }
      throw err;
    }
  }

  /**
   * System health status (ClickHouse, Redis, PostgreSQL)
   */
  async getHealth(): Promise<HealthResponse> {
    return this.request<HealthResponse>('/health');
  }

  /**
   * Moving-window service metrics (throughput, error rate, latency percentiles)
   */
  async getServiceMetrics(minutes = 5, projectId?: string): Promise<ServiceMetrics[]> {
    const params = new URLSearchParams({ minutes: String(minutes) });
    if (projectId) params.set('projectId', projectId);
    const qs = params.toString();

    try {
      return await this.request<ServiceMetrics[]>(
        `/anomalies/metrics?${qs}`,
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        throw err;
      }
      // Fallback to legacy moving-window route if needed
      return this.request<ServiceMetrics[]>(
        `/v1/metrics/moving-window?${qs}`,
      );
    }
  }

  /**
   * Interactive service dependency topology graph and edge metrics
   */
  async getTopology(params?: {
    minutes?: number;
    projectId?: string;
    includeExternal?: boolean;
  }): Promise<ServiceMapResponse> {
    const searchParams = new URLSearchParams();
    if (params?.minutes) searchParams.set('minutes', String(params.minutes));
    if (params?.projectId) searchParams.set('projectId', params.projectId);
    if (params?.includeExternal !== undefined) {
      searchParams.set('includeExternal', String(params.includeExternal));
    }
    const query = searchParams.toString();
    return this.request<ServiceMapResponse>(
      `/v1/topology${query ? `?${query}` : ''}`,
    );
  }

  /**
   * List recent incidents with optional status or service filter
   */
  async getIncidents(params?: {
    projectId?: string;
    status?: string;
    serviceName?: string;
    limit?: number;
  }): Promise<Incident[]> {
    const searchParams = new URLSearchParams();
    if (params?.projectId) searchParams.set('projectId', params.projectId);
    if (params?.status) searchParams.set('status', params.status);
    if (params?.serviceName) searchParams.set('serviceName', params.serviceName);
    if (params?.limit) searchParams.set('limit', String(params.limit));

    const query = searchParams.toString();
    return this.request<Incident[]>(`/incidents${query ? `?${query}` : ''}`);
  }

  /**
   * Single incident details including Markdown post-mortem
   */
  async getIncident(id: string): Promise<Incident> {
    return this.request<Incident>(`/incidents/${id}`);
  }

  /**
   * Re-synthesize root-cause post-mortem with AI
   */
  async diagnoseIncident(id: string, traceId?: string): Promise<Incident> {
    const query = traceId ? `?traceId=${encodeURIComponent(traceId)}` : '';
    return this.request<Incident>(`/incidents/${id}/diagnose${query}`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  }

  /**
   * Opens an official GitHub issue for the incident with the AI post-mortem report
   */
  async createGithubIssue(id: string): Promise<Incident> {
    return this.request<Incident>(`/incidents/${id}/github-issue`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  }

  /**
   * Transitions an incident status (e.g., RESOLVED or reopening)
   */
  async updateIncidentStatus(
    id: string,
    status: IncidentStatus,
  ): Promise<Incident> {
    return this.request<Incident>(`/v1/incidents/${encodeURIComponent(id)}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
  }

  /**
   * Fetches persisted AI investigator chat history for an incident
   */
  async getIncidentChat(incidentId: string): Promise<IncidentChatHistoryResponse> {
    return this.request<IncidentChatHistoryResponse>(
      `/v1/incidents/${encodeURIComponent(incidentId)}/chat`,
    );
  }

  /**
   * Sends a follow-up question to the incident AI investigator
   */
  async sendIncidentChatMessage(
    incidentId: string,
    message: string,
  ): Promise<SendIncidentChatMessageResponse> {
    return this.request<SendIncidentChatMessageResponse>(
      `/v1/incidents/${encodeURIComponent(incidentId)}/chat`,
      {
        method: 'POST',
        body: JSON.stringify({ message }),
      },
    );
  }

  /**
   * Clears all persisted AI investigator chat messages for an incident
   */
  async clearIncidentChat(incidentId: string): Promise<ClearIncidentChatResponse> {
    return this.request<ClearIncidentChatResponse>(
      `/v1/incidents/${encodeURIComponent(incidentId)}/chat`,
      {
        method: 'DELETE',
      },
    );
  }

  /**
   * Fetch reconstructed span tree and critical failure path
   */
  async getTraceTree(traceId: string, projectId?: string): Promise<TraceTreeResponse> {
    const query = projectId ? `?projectId=${encodeURIComponent(projectId)}` : '';
    return this.request<TraceTreeResponse>(
      `/traces/${encodeURIComponent(traceId)}/tree${query}`,
    );
  }

  /**
   * List recently ingested traces for one-click exploration
   */
  async getRecentTraces(limit = 20, projectId?: string): Promise<RecentTraceItem[]> {
    const params = new URLSearchParams({ limit: String(limit) });
    if (projectId) params.set('projectId', projectId);
    return this.request<RecentTraceItem[]>(`/traces/recent?${params.toString()}`);
  }

  /**
   * Multi-attribute trace search scoped by projectId with pagination
   */
  async searchTraces(params?: {
    projectId?: string;
    q?: string;
    status?: string;
    service?: string;
    minDurationMs?: number;
    maxDurationMs?: number;
    minutes?: number;
    limit?: number;
    offset?: number;
  }): Promise<TraceSearchResponse> {
    const searchParams = new URLSearchParams();
    if (params?.projectId) searchParams.set('projectId', params.projectId);
    if (params?.q) searchParams.set('q', params.q);
    if (params?.status) searchParams.set('status', params.status);
    if (params?.service) searchParams.set('service', params.service);
    if (params?.minDurationMs !== undefined) {
      searchParams.set('minDurationMs', String(params.minDurationMs));
    }
    if (params?.maxDurationMs !== undefined) {
      searchParams.set('maxDurationMs', String(params.maxDurationMs));
    }
    if (params?.minutes !== undefined) {
      searchParams.set('minutes', String(params.minutes));
    }
    if (params?.limit !== undefined) {
      searchParams.set('limit', String(params.limit));
    }
    if (params?.offset !== undefined) {
      searchParams.set('offset', String(params.offset));
    }
    const qs = searchParams.toString();
    return this.request<TraceSearchResponse>(
      `/v1/traces-view/search${qs ? `?${qs}` : ''}`,
    );
  }

  /**
   * Trigger immediate anomaly evaluation against ClickHouse
   */
  async triggerAnomalyCheck(projectId?: string): Promise<{
    evaluatedServices: number;
    anomaliesBreached: number;
    incidents: Incident[];
  }> {
    const query = projectId ? `?projectId=${encodeURIComponent(projectId)}` : '';
    return this.request(`/v1/anomaly/check${query}`, {
      method: 'POST',
    });
  }

  /**
   * Retrieves GitHub integration status (App installation, connected repo, etc.)
   */
  async getGithubIntegrationStatus(projectId?: string): Promise<GithubIntegrationStatus> {
    const query = projectId ? `?projectId=${encodeURIComponent(projectId)}` : '';
    return this.request<GithubIntegrationStatus>(`/integrations/github/status${query}`);
  }

  /**
   * Completes GitHub App installation callback
   */
  async installGithubApp(
    installationId: number,
    projectId?: string,
    state?: string,
  ): Promise<{
    installation: any;
    repositories: GithubRepository[];
    project: any;
  }> {
    return this.request('/integrations/github/install', {
      method: 'POST',
      body: JSON.stringify({ installationId, projectId, state }),
    });
  }

  /**
   * Fetches repositories available to the installation
   */
  async getGithubRepositories(
    installationId?: number,
    projectId?: string,
  ): Promise<{ installationId: number | null; repositories: GithubRepository[] }> {
    const params = new URLSearchParams();
    if (installationId) params.set('installationId', String(installationId));
    if (projectId) params.set('projectId', projectId);
    const query = params.toString();
    return this.request(`/integrations/github/repositories${query ? `?${query}` : ''}`);
  }

  /**
   * Links a specific repository to a project
   */
  async linkGithubRepository(
    projectId: string,
    repoOwner: string,
    repoName: string,
    defaultBranch?: string,
  ): Promise<any> {
    return this.request('/integrations/github/link-repo', {
      method: 'PUT',
      body: JSON.stringify({ projectId, repoOwner, repoName, defaultBranch }),
    });
  }

  /**
   * Fetches recent commits on the linked repository & branch
   */
  async getGithubCommits(
    projectId: string,
    branch?: string,
    limit = 10,
  ): Promise<GithubCommitsResponse> {
    const params = new URLSearchParams({
      projectId,
      limit: String(limit),
    });
    if (branch) params.set('branch', branch);
    return this.request<GithubCommitsResponse>(
      `/v1/integrations/github/commits?${params.toString()}`,
    );
  }

  /**
   * Disconnects GitHub from a project
   */
  async disconnectGithub(projectId: string): Promise<any> {
    return this.request('/integrations/github/disconnect', {
      method: 'POST',
      body: JSON.stringify({ projectId }),
    });
  }

  // ==========================================
  // Native Authentication & Multi-Tenancy APIs
  // ==========================================

  /**
   * Register a new account with email & password
   */
  async register(data: { email: string; password: string; name?: string }): Promise<{
    user: User;
    project: ProjectItem;
    defaultApiKey: string;
    token: string;
  }> {
    return this.request('/v1/auth/register', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  /**
   * Log in with email & password
   */
  async login(data: { email: string; password: string }): Promise<{
    user: User;
    projects: ProjectItem[];
    token: string;
  }> {
    return this.request('/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  /**
   * Clears the HTTP-only session cookie
   */
  async logout(): Promise<{ success: boolean; message: string }> {
    return this.request('/v1/auth/logout', {
      method: 'POST',
    });
  }

  /**
   * Returns currently authenticated user and their projects
   */
  async getMe(): Promise<{ user: User; projects: ProjectItem[] }> {
    return this.request('/v1/auth/me');
  }

  /**
   * List all projects the logged-in user belongs to
   */
  async getProjects(): Promise<ProjectItem[]> {
    return this.request('/v1/projects');
  }

  /**
   * Retrieves single project details
   */
  async getProject(id: string): Promise<ProjectItem> {
    return this.request(`/v1/projects/${id}`);
  }

  /**
   * Creates a new project with a unique slug
   */
  async createProject(name: string, slug?: string): Promise<{
    project: ProjectItem;
    defaultApiKey?: string;
    apiKey?: ApiKeyItem;
  }> {
    return this.request('/v1/projects', {
      method: 'POST',
      body: JSON.stringify({ name, slug }),
    });
  }

  /**
   * Deletes a project
   */
  async deleteProject(id: string): Promise<{ success: boolean; message: string }> {
    return this.request(`/v1/projects/${id}`, {
      method: 'DELETE',
    });
  }

  /**
   * List active API keys for a project
   */
  async getProjectApiKeys(projectId: string): Promise<ApiKeyItem[]> {
    return this.request(`/v1/projects/${projectId}/api-keys`);
  }

  /**
   * Generates a new secret ingestion API key (tp_live_<32_random_hex>)
   */
  async createProjectApiKey(
    projectId: string,
    name: string,
    rateLimit?: number,
  ): Promise<ApiKeyItem> {
    return this.request(`/v1/projects/${projectId}/api-keys`, {
      method: 'POST',
      body: JSON.stringify({ name, rateLimit }),
    });
  }

  /**
   * Revokes/deletes an active API key
   */
  async revokeProjectApiKey(
    projectId: string,
    keyId: string,
  ): Promise<{ success: boolean; message: string }> {
    return this.request(`/v1/projects/${projectId}/api-keys/${keyId}`, {
      method: 'DELETE',
    });
  }

  /**
   * Returns the backend URL that initiates the GitHub OAuth 2.0 redirect flow.
   */
  getGithubOAuthUrl(): string {
    return `${this.baseUrl}/v1/auth/github`;
  }

  /**
   * Verifies and logs in directly with a real GitHub Personal Access Token (100% Free, real GitHub API verification)
   */
  async loginWithGithubToken(token: string): Promise<{
    user: User;
    token: string;
    project: ProjectItem;
  }> {
    return this.request('/v1/auth/github/token', {
      method: 'POST',
      body: JSON.stringify({ token }),
    });
  }

  /**
   * Links a verified GitHub identity to an already logged-in user
   */
  async linkGithubToken(token: string): Promise<{ user: User; message: string }> {
    return this.request('/v1/auth/github/link', {
      method: 'POST',
      body: JSON.stringify({ token }),
    });
  }

  // ==========================================
  // User & Team Management APIs
  // ==========================================

  /**
   * Lists all users in the workspace
   */
  async getUsers(): Promise<User[]> {
    return this.request('/v1/users');
  }

  /**
   * Gets current user profile with owned projects
   */
  async getUserProfile(): Promise<User & { projects: ProjectItem[] }> {
    return this.request('/v1/users/me');
  }

  /**
   * Updates user profile (name, avatarUrl)
   */
  async updateProfile(data: { name?: string; avatarUrl?: string }): Promise<User> {
    return this.request('/v1/users/me', {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  /**
   * Updates a user's role (ADMIN, MEMBER, VIEWER)
   */
  async updateUserRole(
    userId: string,
    role: 'ADMIN' | 'MEMBER' | 'VIEWER' | string,
  ): Promise<User> {
    return this.request(`/v1/users/${userId}/role`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    });
  }

  /**
   * Invites a new team member
   */
  async inviteUser(data: {
    email: string;
    name?: string;
    role?: 'ADMIN' | 'MEMBER' | 'VIEWER' | string;
  }): Promise<{ user: User; project: ProjectItem; temporaryPassword?: string }> {
    return this.request('/v1/users/invite', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  // ==========================================
  // Slack Integration APIs
  // ==========================================

  /**
   * Retrieves Slack OAuth status, connected workspace, and configured channels
   */
  async getSlackStatus(projectId?: string): Promise<SlackIntegrationStatus> {
    const query = projectId ? `?projectId=${encodeURIComponent(projectId)}` : '';
    return this.request<SlackIntegrationStatus>(`/v1/integrations/slack/status${query}`);
  }

  /**
   * Generates a 1-click Slack OAuth v2 authorization URL for a project
   */
  async getSlackOAuthUrl(
    projectId?: string,
    mode?: 'bot' | 'webhook',
  ): Promise<{ url: string }> {
    const params = new URLSearchParams();
    if (projectId) params.set('projectId', projectId);
    if (mode) params.set('mode', mode);
    const query = params.toString();
    return this.request<{ url: string }>(
      `/v1/integrations/slack/oauth/url${query ? `?${query}` : ''}`,
    );
  }

  /**
   * Lists public & private Slack channels from the connected workspace
   */
  async getSlackWorkspaceChannels(projectId: string): Promise<{
    teamName: string;
    channels: SlackWorkspaceChannel[];
  }> {
    return this.request(
      `/v1/integrations/slack/channels?projectId=${encodeURIComponent(projectId)}`,
    );
  }

  /**
   * Disconnects the Slack workspace OAuth installation from a project
   */
  async disconnectSlack(projectId: string): Promise<{ disconnected: boolean; projectId: string }> {
    return this.request('/v1/integrations/slack/disconnect', {
      method: 'POST',
      body: JSON.stringify({ projectId }),
    });
  }

  /**
   * Lists Slack channels configured for a project
   */
  async getSlackChannels(projectId?: string): Promise<{
    projectId: string | null;
    channels: NotificationChannelItem[];
  }> {
    const query = projectId ? `?projectId=${encodeURIComponent(projectId)}` : '';
    return this.request(`/v1/integrations/slack${query}`);
  }

  /**
   * Adds a new Slack alert channel (connected workspace channel or webhook URL fallback)
   */
  async createSlackChannel(data: {
    projectId: string;
    name?: string;
    slackChannelId?: string;
    slackChannelName?: string;
    webhookUrl?: string;
    isEnabled?: boolean;
    minSeverity?: AlertSeverity;
    alertOnOpen?: boolean;
    alertOnResolve?: boolean;
  }): Promise<{ channel: NotificationChannelItem }> {
    return this.request('/v1/integrations/slack', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  /**
   * Updates an existing Slack webhook channel configuration
   */
  async updateSlackChannel(
    channelId: string,
    data: {
      name?: string;
      webhookUrl?: string;
      isEnabled?: boolean;
      minSeverity?: AlertSeverity;
      alertOnOpen?: boolean;
      alertOnResolve?: boolean;
    },
  ): Promise<{ channel: NotificationChannelItem }> {
    return this.request(`/v1/integrations/slack/${encodeURIComponent(channelId)}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  /**
   * Deletes a Slack webhook channel integration
   */
  async deleteSlackChannel(channelId: string): Promise<{ deleted: boolean; id: string }> {
    return this.request(`/v1/integrations/slack/${encodeURIComponent(channelId)}`, {
      method: 'DELETE',
    });
  }

  /**
   * Sends a test Slack Block Kit message to verify webhook connectivity
   */
  async testSlackChannel(channelId: string): Promise<TestNotificationChannelResult> {
    return this.request(`/v1/integrations/slack/${encodeURIComponent(channelId)}/test`, {
      method: 'POST',
    });
  }

  // ==========================================
  // In-App Notifications APIs
  // ==========================================

  /**
   * Lists in-app notifications and unread count for the active project
   */
  async getNotifications(
    projectId?: string,
    unreadOnly = false,
    limit = 25,
  ): Promise<InAppNotificationsResponse> {
    const params = new URLSearchParams({ limit: String(limit) });
    if (projectId) params.set('projectId', projectId);
    if (unreadOnly) params.set('unreadOnly', 'true');
    return this.request<InAppNotificationsResponse>(
      `/v1/notifications?${params.toString()}`,
    );
  }

  /**
   * Marks a single in-app notification as read
   */
  async markNotificationRead(id: string): Promise<InAppNotificationItem> {
    return this.request<InAppNotificationItem>(
      `/v1/notifications/${encodeURIComponent(id)}/read`,
      { method: 'PATCH' },
    );
  }

  /**
   * Marks all unread in-app notifications as read for a project
   */
  async markAllNotificationsRead(
    projectId?: string,
  ): Promise<{ updatedCount: number }> {
    const query = projectId ? `?projectId=${encodeURIComponent(projectId)}` : '';
    return this.request<{ updatedCount: number }>(
      `/v1/notifications/read-all${query}`,
      { method: 'POST', body: JSON.stringify({ projectId }) },
    );
  }

  // ==========================================
  // Multi-Tenant Cloud Deployments APIs
  // ==========================================

  /**
   * Lists recent deployments for the active project
   */
  async getDeployments(params?: {
    projectId?: string;
    environment?: string;
    provider?: DeployProvider;
    limit?: number;
  }): Promise<{ deployments: DeploymentItem[] }> {
    const searchParams = new URLSearchParams();
    if (params?.projectId) searchParams.set('projectId', params.projectId);
    if (params?.environment && params.environment !== 'all') {
      searchParams.set('environment', params.environment);
    }
    if (params?.provider) searchParams.set('provider', params.provider);
    if (params?.limit) searchParams.set('limit', String(params.limit));
    const qs = searchParams.toString();
    return this.request<{ deployments: DeploymentItem[] }>(
      `/v1/deployments${qs ? `?${qs}` : ''}`,
    );
  }

  /**
   * Lists Render/Vercel/Custom deployment connections for a project
   */
  async getDeployConnections(
    projectId?: string,
  ): Promise<{ connections: DeployConnectionView[] }> {
    const query = projectId ? `?projectId=${encodeURIComponent(projectId)}` : '';
    return this.request<{ connections: DeployConnectionView[] }>(
      `/v1/deployments/connections${query}`,
    );
  }

  /**
   * Creates a new per-project Render, Vercel, or Custom deployment connection
   */
  async createDeployConnection(data: {
    projectId: string;
    provider: DeployProvider;
    displayName: string;
    externalServiceId?: string;
    apiToken?: string;
    isEnabled?: boolean;
  }): Promise<CreateDeployConnectionResponse> {
    return this.request<CreateDeployConnectionResponse>(
      '/v1/deployments/connections',
      {
        method: 'POST',
        body: JSON.stringify(data),
      },
    );
  }

  /**
   * Updates an existing deployment connection (displayName, externalServiceId, apiToken, isEnabled)
   */
  async updateDeployConnection(
    connectionId: string,
    data: {
      displayName?: string;
      externalServiceId?: string | null;
      apiToken?: string | null;
      isEnabled?: boolean;
    },
  ): Promise<{ connection: DeployConnectionView }> {
    return this.request<{ connection: DeployConnectionView }>(
      `/v1/deployments/connections/${encodeURIComponent(connectionId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(data),
      },
    );
  }

  /**
   * Reveals the decrypted webhook signing secret for a connection
   */
  async revealDeploySecret(
    connectionId: string,
  ): Promise<RevealDeploySecretResponse> {
    return this.request<RevealDeploySecretResponse>(
      `/v1/deployments/connections/${encodeURIComponent(connectionId)}/secret`,
    );
  }

  /**
   * Rotates a connection's webhook signing secret
   */
  async rotateDeploySecret(
    connectionId: string,
  ): Promise<RotateDeploySecretResponse> {
    return this.request<RotateDeploySecretResponse>(
      `/v1/deployments/connections/${encodeURIComponent(connectionId)}/rotate-secret`,
      { method: 'POST', body: JSON.stringify({}) },
    );
  }

  /**
   * Syncs recent deployments from Render or Vercel using the project's encrypted API token
   */
  async syncDeployConnection(
    connectionId: string,
  ): Promise<SyncDeploymentsResponse> {
    return this.request<SyncDeploymentsResponse>(
      `/v1/deployments/connections/${encodeURIComponent(connectionId)}/sync`,
      { method: 'POST', body: JSON.stringify({}) },
    );
  }

  /**
   * Triggers a simulated test deployment event for local verification
   */
  async testDeployConnection(
    connectionId: string,
  ): Promise<TestDeployConnectionResponse> {
    return this.request<TestDeployConnectionResponse>(
      `/v1/deployments/connections/${encodeURIComponent(connectionId)}/test`,
      { method: 'POST', body: JSON.stringify({}) },
    );
  }

  /**
   * Deletes a deployment connection
   */
  async deleteDeployConnection(
    connectionId: string,
  ): Promise<{ deleted: boolean; id: string }> {
    return this.request<{ deleted: boolean; id: string }>(
      `/v1/deployments/connections/${encodeURIComponent(connectionId)}`,
      { method: 'DELETE' },
    );
  }

  // ==========================================
  // 1-Click Vercel OAuth & Render Discovery APIs
  // ==========================================

  async getDeployIntegrationsStatus(
    projectId?: string,
  ): Promise<DeployIntegrationsStatus> {
    const query = projectId ? `?projectId=${encodeURIComponent(projectId)}` : '';
    return this.request<DeployIntegrationsStatus>(
      `/v1/integrations/deployments/status${query}`,
    );
  }

  async getVercelOAuthUrl(projectId?: string): Promise<{ url: string }> {
    const query = projectId ? `?projectId=${encodeURIComponent(projectId)}` : '';
    return this.request<{ url: string }>(
      `/v1/integrations/deployments/vercel/oauth/url${query}`,
    );
  }

  async connectVercelWithToken(
    projectId: string,
    token: string,
  ): Promise<{ projectId: string; installation: any }> {
    return this.request('/v1/integrations/deployments/vercel/connect-token', {
      method: 'POST',
      body: JSON.stringify({ projectId, token }),
    });
  }

  async listVercelProjects(projectId: string): Promise<{
    accountName: string;
    projects: DiscoveredVercelProject[];
  }> {
    return this.request(
      `/v1/integrations/deployments/vercel/projects?projectId=${encodeURIComponent(projectId)}`,
    );
  }

  async linkVercelProject(
    projectId: string,
    vercelProjectId: string,
    vercelProjectName: string,
  ): Promise<SyncDeploymentsResponse> {
    return this.request<SyncDeploymentsResponse>(
      '/v1/integrations/deployments/vercel/link-project',
      {
        method: 'POST',
        body: JSON.stringify({ projectId, vercelProjectId, vercelProjectName }),
      },
    );
  }

  async disconnectVercel(
    projectId: string,
  ): Promise<{ disconnected: boolean; projectId: string }> {
    return this.request('/v1/integrations/deployments/vercel/disconnect', {
      method: 'POST',
      body: JSON.stringify({ projectId }),
    });
  }

  async connectRenderAccount(
    projectId: string,
    apiKey: string,
  ): Promise<{ projectId: string; installation: any }> {
    return this.request('/v1/integrations/deployments/render/connect', {
      method: 'POST',
      body: JSON.stringify({ projectId, apiKey }),
    });
  }

  async listRenderServices(projectId: string): Promise<{
    accountName: string;
    services: DiscoveredRenderService[];
  }> {
    return this.request(
      `/v1/integrations/deployments/render/services?projectId=${encodeURIComponent(projectId)}`,
    );
  }

  async linkRenderService(
    projectId: string,
    renderServiceId: string,
    renderServiceName: string,
  ): Promise<SyncDeploymentsResponse> {
    return this.request<SyncDeploymentsResponse>(
      '/v1/integrations/deployments/render/link-service',
      {
        method: 'POST',
        body: JSON.stringify({ projectId, renderServiceId, renderServiceName }),
      },
    );
  }

  async disconnectRender(
    projectId: string,
  ): Promise<{ disconnected: boolean; projectId: string }> {
    return this.request('/v1/integrations/deployments/render/disconnect', {
      method: 'POST',
      body: JSON.stringify({ projectId }),
    });
  }
}

export const api = new ApiClient(API_BASE_URL);
export default api;
