export interface AuthConfig {
  isProduction: boolean;
  jwtSecret: string;
  cookieSecret: string;
  cookieDomain?: string;
  frontendUrl: string;
  corsAllowedOrigins: string[];
  github: {
    clientId?: string;
    clientSecret?: string;
    redirectUri: string;
    isConfigured: boolean;
  };
}

export const DEV_DEFAULT_JWT_SECRET =
  'tracepulse-native-jwt-session-secret-key-2025';
export const DEV_DEFAULT_COOKIE_SECRET =
  'tracepulse-session-cookie-secret-2025';

const DEV_RUNTIME_JWT_SECRET =
  'tracepulse-dev-only-jwt-secret-key-not-for-production';
const DEV_RUNTIME_COOKIE_SECRET =
  'tracepulse-dev-only-cookie-secret-not-for-production';

const KNOWN_DEV_JWT_SECRETS = new Set([
  DEV_DEFAULT_JWT_SECRET,
  DEV_RUNTIME_JWT_SECRET,
  'changeme',
  'secret',
]);

const KNOWN_DEV_COOKIE_SECRETS = new Set([
  DEV_DEFAULT_COOKIE_SECRET,
  DEV_RUNTIME_COOKIE_SECRET,
  'changeme',
  'secret',
]);

const MIN_PRODUCTION_SECRET_LENGTH = 32;
const DEFAULT_DEV_FRONTEND_URL = 'http://localhost:3000';
const DEFAULT_DEV_CORS_ORIGINS = [
  'http://localhost:3000',
  'http://127.0.0.1:3000',
];
const DEFAULT_DEV_GITHUB_REDIRECT_URI =
  'http://localhost:4000/v1/auth/github/callback';

function trimOrUndefined(value: string | undefined): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function normalizeOrigin(rawOrigin: string, label = 'origin'): string {
  const trimmed = rawOrigin.trim();
  if (!trimmed || trimmed === '*') {
    throw new Error(`Invalid ${label}: wildcard or empty origin is not allowed.`);
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid ${label}: "${trimmed}" is not a valid URL.`);
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(
      `Invalid ${label}: "${trimmed}" must use http or https protocol.`,
    );
  }

  return parsed.origin;
}

function validateHttpUrl(rawUrl: string, label: string): string {
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid ${label}: "${trimmed}" is not a valid URL.`);
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(
      `Invalid ${label}: "${trimmed}" must use http or https protocol.`,
    );
  }

  return trimmed;
}

function validateSecret(
  rawSecret: string | undefined,
  envName: string,
  knownDefaults: Set<string>,
  devFallback: string,
  isProduction: boolean,
): string {
  const secret = trimOrUndefined(rawSecret);

  if (!isProduction) {
    return secret || devFallback;
  }

  if (!secret) {
    throw new Error(
      `Missing required production secret: ${envName} must be set when NODE_ENV=production.`,
    );
  }

  if (knownDefaults.has(secret)) {
    throw new Error(
      `Insecure production secret: ${envName} cannot use a known development fallback value.`,
    );
  }

  if (secret.length < MIN_PRODUCTION_SECRET_LENGTH) {
    throw new Error(
      `Insecure production secret: ${envName} must be at least ${MIN_PRODUCTION_SECRET_LENGTH} characters long.`,
    );
  }

  return secret;
}

function validateCookieDomain(rawDomain: string | undefined): string | undefined {
  const domain = trimOrUndefined(rawDomain);
  if (!domain) return undefined;

  if (/[\s;/:]/.test(domain)) {
    throw new Error(
      'Invalid COOKIE_DOMAIN: must be a bare domain name without scheme, path, or whitespace.',
    );
  }

  return domain;
}

export function buildAuthConfig(
  env: Record<string, string | undefined>,
): AuthConfig {
  const nodeEnv = trimOrUndefined(env.NODE_ENV) || 'development';
  const isProduction = nodeEnv === 'production';

  const jwtSecret = validateSecret(
    env.JWT_SECRET,
    'JWT_SECRET',
    KNOWN_DEV_JWT_SECRETS,
    DEV_RUNTIME_JWT_SECRET,
    isProduction,
  );

  const cookieSecret = validateSecret(
    env.COOKIE_SECRET,
    'COOKIE_SECRET',
    KNOWN_DEV_COOKIE_SECRETS,
    DEV_RUNTIME_COOKIE_SECRET,
    isProduction,
  );

  const rawFrontendUrl = trimOrUndefined(env.FRONTEND_URL);
  if (isProduction && !rawFrontendUrl) {
    throw new Error(
      'Missing required production configuration: FRONTEND_URL must be set when NODE_ENV=production.',
    );
  }

  const frontendUrl = normalizeOrigin(
    rawFrontendUrl || DEFAULT_DEV_FRONTEND_URL,
    'FRONTEND_URL',
  );

  const originSet = new Set<string>([frontendUrl]);

  if (!isProduction && !rawFrontendUrl) {
    for (const devOrigin of DEFAULT_DEV_CORS_ORIGINS) {
      originSet.add(devOrigin);
    }
  }

  const rawCorsOrigins = trimOrUndefined(env.CORS_ORIGINS);
  if (rawCorsOrigins) {
    for (const part of rawCorsOrigins.split(',')) {
      const candidate = part.trim();
      if (!candidate) continue;
      originSet.add(normalizeOrigin(candidate, 'CORS_ORIGINS'));
    }
  }

  const cookieDomain = validateCookieDomain(env.COOKIE_DOMAIN);

  const clientId =
    trimOrUndefined(env.GITHUB_CLIENT_ID) ||
    trimOrUndefined(env.GITHUB_APP_CLIENT_ID);
  const clientSecret =
    trimOrUndefined(env.GITHUB_CLIENT_SECRET) ||
    trimOrUndefined(env.GITHUB_APP_CLIENT_SECRET);

  if ((clientId && !clientSecret) || (!clientId && clientSecret)) {
    throw new Error(
      'Incomplete GitHub OAuth configuration: both client ID and client secret must be set together.',
    );
  }

  const rawRedirectUri = trimOrUndefined(env.GITHUB_OAUTH_REDIRECT_URI);
  if (isProduction && clientId && !rawRedirectUri) {
    throw new Error(
      'Missing required production configuration: GITHUB_OAUTH_REDIRECT_URI must be set when GitHub OAuth is enabled.',
    );
  }

  const redirectUri = validateHttpUrl(
    rawRedirectUri || DEFAULT_DEV_GITHUB_REDIRECT_URI,
    'GITHUB_OAUTH_REDIRECT_URI',
  );

  return {
    isProduction,
    jwtSecret,
    cookieSecret,
    cookieDomain,
    frontendUrl,
    corsAllowedOrigins: Array.from(originSet),
    github: {
      clientId,
      clientSecret,
      redirectUri,
      isConfigured: Boolean(clientId && clientSecret),
    },
  };
}

/**
 * Creates a strict CORS origin validator backed by an explicit allowlist.
 * Requests without an Origin header (curl, OTLP exporters, healthchecks,
 * top-level browser navigations) proceed without reflecting CORS headers.
 */
export function createCorsOriginValidator(allowedOrigins: readonly string[]) {
  const allowSet = new Set<string>();
  for (const origin of allowedOrigins) {
    allowSet.add(normalizeOrigin(origin, 'CORS_ORIGINS'));
  }

  return (
    origin: string | undefined,
    callback: (err: Error | null, origin?: string | boolean) => void,
  ) => {
    if (!origin) {
      callback(null, false);
      return;
    }

    try {
      const normalized = normalizeOrigin(origin, 'Origin header');
      if (allowSet.has(normalized)) {
        callback(null, normalized);
        return;
      }
    } catch {
      // Malformed or wildcard Origin header is rejected cleanly.
    }

    callback(null, false);
  };
}
