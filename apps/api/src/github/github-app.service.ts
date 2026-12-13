import {
  BadGatewayException,
  BadRequestException,
  Injectable,
  Logger,
  OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';
import {
  GithubInstallationSummary,
  GithubRepositorySummary,
} from './github.types';

interface CachedToken {
  token: string;
  expiresAt: number; // unix timestamp in ms
}

@Injectable()
export class GithubAppService implements OnModuleDestroy {
  private readonly logger = new Logger(GithubAppService.name);
  private readonly apiBaseUrl: string;
  private readonly appId: string | undefined;
  private readonly privateKey: string | undefined;
  private readonly appSlug: string;

  // In-memory token cache: installationId -> CachedToken
  private readonly tokenCache = new Map<number, CachedToken>();

  constructor(private readonly configService: ConfigService) {
    this.apiBaseUrl =
      this.configService.get<string>('GITHUB_API_BASE_URL') ||
      process.env.GITHUB_API_BASE_URL ||
      'https://api.github.com';
    this.appId =
      this.configService.get<string>('GITHUB_APP_ID') ||
      process.env.GITHUB_APP_ID ||
      undefined;

    const rawKey =
      this.configService.get<string>('GITHUB_APP_PRIVATE_KEY') ||
      process.env.GITHUB_APP_PRIVATE_KEY ||
      undefined;

    this.privateKey = rawKey ? this.normalizePrivateKey(rawKey) : undefined;
    this.appSlug =
      this.configService.get<string>('GITHUB_APP_SLUG') ||
      process.env.GITHUB_APP_SLUG ||
      'tracepulse-apm';
  }

  onModuleDestroy() {
    this.tokenCache.clear();
  }

  /**
   * Helper to normalize private keys that have escaped newlines in environment variables.
   */
  private normalizePrivateKey(key: string): string {
    let normalized = key.trim();
    if (normalized.includes('\\n')) {
      normalized = normalized.replace(/\\n/g, '\n');
    }
    return normalized;
  }

  /**
   * Returns true if GitHub App credentials (App ID + Private Key) are present.
   */
  isAppConfigured(): boolean {
    return Boolean(
      this.appId &&
        this.appId.trim().length > 0 &&
        this.privateKey &&
        this.privateKey.trim().length > 0,
    );
  }

  /**
   * Gets the GitHub App public slug.
   */
  getAppSlug(): string {
    return this.appSlug;
  }

  /**
   * Constructs the GitHub App installation URL where users select their repositories.
   */
  getInstallUrl(state?: string): string {
    const query = state ? `?state=${encodeURIComponent(state)}` : '';
    return `https://github.com/apps/${this.appSlug}/installations/new${query}`;
  }

  /**
   * Generates a signed RS256 JWT authenticated as the GitHub App.
   * Valid for 10 minutes (maximum permitted by GitHub).
   */
  generateAppJwt(): string {
    if (!this.isAppConfigured()) {
      throw new Error(
        'GitHub App is not configured. Set GITHUB_APP_ID and GITHUB_APP_PRIVATE_KEY.',
      );
    }

    const now = Math.floor(Date.now() / 1000);
    const header = {
      alg: 'RS256',
      typ: 'JWT',
    };
    const payload = {
      iat: now - 60, // 60s in the past to allow for clock drift
      exp: now + 600, // 10 minutes (max allowed by GitHub)
      iss: this.appId!.trim(),
    };

    const encodedHeader = Buffer.from(JSON.stringify(header)).toString('base64url');
    const encodedPayload = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const dataToSign = `${encodedHeader}.${encodedPayload}`;

    const signer = crypto.createSign('RSA-SHA256');
    signer.update(dataToSign);
    const signature = signer.sign(this.privateKey!);
    const encodedSignature = Buffer.from(signature).toString('base64url');

    return `${dataToSign}.${encodedSignature}`;
  }

  /**
   * Retrieves an ephemeral Installation Access Token for a specific installation ID.
   * Caches active tokens until 5 minutes before expiration (standard duration is 60 minutes).
   */
  async getInstallationAccessToken(installationId: number): Promise<string> {
    const cached = this.tokenCache.get(installationId);
    const now = Date.now();

    // Cache hit: token is valid for at least 5 more minutes
    if (cached && cached.expiresAt - now > 5 * 60 * 1000) {
      return cached.token;
    }

    const appJwt = this.generateAppJwt();
    const url = `${this.apiBaseUrl}/app/installations/${installationId}/access_tokens`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10_000);

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${appJwt}`,
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'TracePulse-APM',
        },
        signal: controller.signal,
      });

      if (!res.ok) {
        const errorText = await res.text().catch(() => '');
        throw new BadGatewayException(
          `Failed to exchange installation token for ID ${installationId} (HTTP ${res.status}): ${errorText.slice(0, 200)}`,
        );
      }

      const data = (await res.json()) as any;
      const token = data.token as string;
      const expiresAt = data.expires_at ? new Date(data.expires_at).getTime() : now + 55 * 60 * 1000;

      if (this.tokenCache.size >= 100) {
        for (const [id, entry] of this.tokenCache.entries()) {
          if (entry.expiresAt <= now) {
            this.tokenCache.delete(id);
          }
        }
      }
      this.tokenCache.set(installationId, { token, expiresAt });
      this.logger.debug(
        `Minted new GitHub App installation token for installation ${installationId} (expires: ${new Date(expiresAt).toISOString()})`,
      );

      return token;
    } finally {
      clearTimeout(timeout);
    }
  }

  /**
   * Retrieves account and organization details for an installation ID.
   */
  async getInstallationDetails(installationId: number): Promise<GithubInstallationSummary> {
    const appJwt = this.generateAppJwt();
    const url = `${this.apiBaseUrl}/app/installations/${installationId}`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10_000);

    try {
      const res = await fetch(url, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${appJwt}`,
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'TracePulse-APM',
        },
        signal: controller.signal,
      });

      if (!res.ok) {
        const err = await res.text().catch(() => '');
        if (res.status === 404) {
          throw new BadRequestException(
            `GitHub App installation #${installationId} was not found.`,
          );
        }
        throw new BadGatewayException(
          `Failed to fetch installation details (HTTP ${res.status}): ${err.slice(0, 200)}`,
        );
      }

      const data = (await res.json()) as any;
      return {
        id: data.id,
        accountLogin: data.account?.login || 'unknown',
        accountType: data.account?.type || 'User',
        accountAvatar: data.account?.avatar_url,
        htmlUrl: data.html_url,
      };
    } finally {
      clearTimeout(timeout);
    }
  }

  /**
   * Lists all repositories granted to this installation by the user.
   */
  async getInstallationRepositories(installationId: number): Promise<GithubRepositorySummary[]> {
    const token = await this.getInstallationAccessToken(installationId);
    const url = `${this.apiBaseUrl}/installation/repositories?per_page=100`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10_000);

    try {
      const res = await fetch(url, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'TracePulse-APM',
        },
        signal: controller.signal,
      });

      if (!res.ok) {
        const err = await res.text().catch(() => '');
        throw new BadGatewayException(
          `Failed to fetch installation repositories (HTTP ${res.status}): ${err.slice(0, 200)}`,
        );
      }

      const data = (await res.json()) as any;
      const repositories = data.repositories || [];

      return repositories.map((r: any) => ({
        id: r.id,
        name: r.name,
        fullName: r.full_name,
        owner: r.owner?.login,
        private: Boolean(r.private),
        htmlUrl: r.html_url,
        defaultBranch: r.default_branch || 'main',
        description: r.description || undefined,
      }));
    } finally {
      clearTimeout(timeout);
    }
  }
}
