import { describe, it, expect } from 'vitest';
import {
  buildAuthConfig,
  createCorsOriginValidator,
  DEV_DEFAULT_COOKIE_SECRET,
  DEV_DEFAULT_JWT_SECRET,
} from './auth.config';

const VALID_PROD_JWT_SECRET =
  'prod-jwt-secret-9f8e7d6c5b4a3210fedcba9876543210';
const VALID_PROD_COOKIE_SECRET =
  'prod-cookie-secret-0123456789abcdef0123456789abcdef';

function evaluateCorsOrigin(
  validator: ReturnType<typeof createCorsOriginValidator>,
  origin: string | undefined,
): Promise<{ err: Error | null; result: string | boolean | undefined }> {
  return new Promise((resolve) => {
    validator(origin, (err, result) => {
      resolve({ err, result });
    });
  });
}

describe('AuthConfig & CORS Security', () => {
  describe('Development defaults', () => {
    it('provides convenient localhost defaults in development when optional vars are omitted', () => {
      const cfg = buildAuthConfig({ NODE_ENV: 'development' });

      expect(cfg.isProduction).toBe(false);
      expect(cfg.frontendUrl).toBe('http://localhost:3000');
      expect(cfg.corsAllowedOrigins).toContain('http://localhost:3000');
      expect(cfg.corsAllowedOrigins).toContain('http://127.0.0.1:3000');
      expect(cfg.jwtSecret).toBeTruthy();
      expect(cfg.cookieSecret).toBeTruthy();
      expect(cfg.github.isConfigured).toBe(false);
    });

    it('allows explicit dev fallback strings when NODE_ENV is not production', () => {
      const cfg = buildAuthConfig({
        NODE_ENV: 'development',
        JWT_SECRET: DEV_DEFAULT_JWT_SECRET,
        COOKIE_SECRET: DEV_DEFAULT_COOKIE_SECRET,
      });

      expect(cfg.jwtSecret).toBe(DEV_DEFAULT_JWT_SECRET);
      expect(cfg.cookieSecret).toBe(DEV_DEFAULT_COOKIE_SECRET);
    });
  });

  describe('Production secret & config validation', () => {
    it('fails fast when JWT_SECRET is missing in production', () => {
      expect(() =>
        buildAuthConfig({
          NODE_ENV: 'production',
          COOKIE_SECRET: VALID_PROD_COOKIE_SECRET,
          FRONTEND_URL: 'https://app.tracepulse.io',
        }),
      ).toThrow(/JWT_SECRET/);
    });

    it('fails fast when COOKIE_SECRET is missing in production', () => {
      expect(() =>
        buildAuthConfig({
          NODE_ENV: 'production',
          JWT_SECRET: VALID_PROD_JWT_SECRET,
          FRONTEND_URL: 'https://app.tracepulse.io',
        }),
      ).toThrow(/COOKIE_SECRET/);
    });

    it('fails fast when JWT_SECRET uses the known development fallback in production without leaking the value', () => {
      let caught: Error | null = null;
      try {
        buildAuthConfig({
          NODE_ENV: 'production',
          JWT_SECRET: DEV_DEFAULT_JWT_SECRET,
          COOKIE_SECRET: VALID_PROD_COOKIE_SECRET,
          FRONTEND_URL: 'https://app.tracepulse.io',
        });
      } catch (err: any) {
        caught = err;
      }

      expect(caught).toBeInstanceOf(Error);
      expect(caught?.message).toMatch(/JWT_SECRET/);
      expect(caught?.message).not.toContain(DEV_DEFAULT_JWT_SECRET);
    });

    it('fails fast when COOKIE_SECRET uses the known development fallback in production without leaking the value', () => {
      let caught: Error | null = null;
      try {
        buildAuthConfig({
          NODE_ENV: 'production',
          JWT_SECRET: VALID_PROD_JWT_SECRET,
          COOKIE_SECRET: DEV_DEFAULT_COOKIE_SECRET,
          FRONTEND_URL: 'https://app.tracepulse.io',
        });
      } catch (err: any) {
        caught = err;
      }

      expect(caught).toBeInstanceOf(Error);
      expect(caught?.message).toMatch(/COOKIE_SECRET/);
      expect(caught?.message).not.toContain(DEV_DEFAULT_COOKIE_SECRET);
    });

    it('fails fast when production secrets are shorter than 32 characters', () => {
      expect(() =>
        buildAuthConfig({
          NODE_ENV: 'production',
          JWT_SECRET: 'short-secret',
          COOKIE_SECRET: VALID_PROD_COOKIE_SECRET,
          FRONTEND_URL: 'https://app.tracepulse.io',
        }),
      ).toThrow(/JWT_SECRET/);
    });

    it('fails fast when FRONTEND_URL is missing in production', () => {
      expect(() =>
        buildAuthConfig({
          NODE_ENV: 'production',
          JWT_SECRET: VALID_PROD_JWT_SECRET,
          COOKIE_SECRET: VALID_PROD_COOKIE_SECRET,
        }),
      ).toThrow(/FRONTEND_URL/);
    });

    it('fails fast when GitHub OAuth credentials are only partially configured', () => {
      expect(() =>
        buildAuthConfig({
          NODE_ENV: 'development',
          GITHUB_CLIENT_ID: 'only-client-id',
        }),
      ).toThrow(/GitHub OAuth/);
    });

    it('fails fast when GitHub OAuth is enabled in production without GITHUB_OAUTH_REDIRECT_URI', () => {
      expect(() =>
        buildAuthConfig({
          NODE_ENV: 'production',
          JWT_SECRET: VALID_PROD_JWT_SECRET,
          COOKIE_SECRET: VALID_PROD_COOKIE_SECRET,
          FRONTEND_URL: 'https://app.tracepulse.io',
          GITHUB_CLIENT_ID: 'gh-prod-id',
          GITHUB_CLIENT_SECRET: 'gh-prod-secret',
        }),
      ).toThrow(/GITHUB_OAUTH_REDIRECT_URI/);
    });

    it('accepts valid production configuration and does not implicitly allow localhost', () => {
      const cfg = buildAuthConfig({
        NODE_ENV: 'production',
        JWT_SECRET: VALID_PROD_JWT_SECRET,
        COOKIE_SECRET: VALID_PROD_COOKIE_SECRET,
        FRONTEND_URL: 'https://app.tracepulse.io/',
        CORS_ORIGINS: 'https://admin.tracepulse.io, https://staging.tracepulse.io/',
        COOKIE_DOMAIN: '.tracepulse.io',
        GITHUB_CLIENT_ID: 'gh-prod-id',
        GITHUB_CLIENT_SECRET: 'gh-prod-secret',
        GITHUB_OAUTH_REDIRECT_URI: 'https://api.tracepulse.io/v1/auth/github/callback',
      });

      expect(cfg.isProduction).toBe(true);
      expect(cfg.frontendUrl).toBe('https://app.tracepulse.io');
      expect(cfg.cookieDomain).toBe('.tracepulse.io');
      expect(cfg.corsAllowedOrigins).toEqual([
        'https://app.tracepulse.io',
        'https://admin.tracepulse.io',
        'https://staging.tracepulse.io',
      ]);
      expect(cfg.corsAllowedOrigins).not.toContain('http://localhost:3000');
    });

    it('rejects wildcard * in CORS_ORIGINS and invalid COOKIE_DOMAIN', () => {
      expect(() =>
        buildAuthConfig({
          NODE_ENV: 'production',
          JWT_SECRET: VALID_PROD_JWT_SECRET,
          COOKIE_SECRET: VALID_PROD_COOKIE_SECRET,
          FRONTEND_URL: 'https://app.tracepulse.io',
          CORS_ORIGINS: '*',
        }),
      ).toThrow(/wildcard/);

      expect(() =>
        buildAuthConfig({
          NODE_ENV: 'development',
          COOKIE_DOMAIN: 'https://bad.domain/path',
        }),
      ).toThrow(/COOKIE_DOMAIN/);
    });
  });

  describe('CORS origin allowlist validator', () => {
    it('allows explicitly allowlisted origins', async () => {
      const cfg = buildAuthConfig({
        NODE_ENV: 'production',
        JWT_SECRET: VALID_PROD_JWT_SECRET,
        COOKIE_SECRET: VALID_PROD_COOKIE_SECRET,
        FRONTEND_URL: 'https://app.tracepulse.io',
        CORS_ORIGINS: 'https://console.tracepulse.io',
      });

      const validator = createCorsOriginValidator(cfg.corsAllowedOrigins);

      await expect(
        evaluateCorsOrigin(validator, 'https://app.tracepulse.io'),
      ).resolves.toEqual({ err: null, result: 'https://app.tracepulse.io' });

      await expect(
        evaluateCorsOrigin(validator, 'https://console.tracepulse.io'),
      ).resolves.toEqual({ err: null, result: 'https://console.tracepulse.io' });
    });

    it('rejects untrusted, arbitrary, localhost (in prod), and malformed origins', async () => {
      const cfg = buildAuthConfig({
        NODE_ENV: 'production',
        JWT_SECRET: VALID_PROD_JWT_SECRET,
        COOKIE_SECRET: VALID_PROD_COOKIE_SECRET,
        FRONTEND_URL: 'https://app.tracepulse.io',
      });

      const validator = createCorsOriginValidator(cfg.corsAllowedOrigins);

      for (const badOrigin of [
        'https://evil.example.com',
        'https://app.tracepulse.io.evil.com',
        'http://app.tracepulse.io', // scheme downgrade
        'http://localhost:3000',
        'null',
        'not-a-url',
        '*',
      ]) {
        await expect(evaluateCorsOrigin(validator, badOrigin)).resolves.toEqual({
          err: null,
          result: false,
        });
      }
    });

    it('handles requests without an Origin header without reflecting CORS headers', async () => {
      const cfg = buildAuthConfig({
        NODE_ENV: 'production',
        JWT_SECRET: VALID_PROD_JWT_SECRET,
        COOKIE_SECRET: VALID_PROD_COOKIE_SECRET,
        FRONTEND_URL: 'https://app.tracepulse.io',
      });

      const validator = createCorsOriginValidator(cfg.corsAllowedOrigins);

      await expect(evaluateCorsOrigin(validator, undefined)).resolves.toEqual({
        err: null,
        result: false,
      });
    });
  });
});
