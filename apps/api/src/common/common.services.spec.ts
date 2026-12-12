import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CryptoService } from './crypto.service';
import { ProjectAuthorizationService } from './project-authorization.service';
import { LlmClientService } from './llm-client.service';

describe('Common Core Services', () => {
  describe('CryptoService', () => {
    it('encrypts/decrypts secrets and verifies HMAC OAuth state tokens', () => {
      const config = new ConfigService({
        NOTIFICATION_ENCRYPTION_KEY: 'enc-key-32-chars-minimum-12345678',
        'auth.jwtSecret': 'jwt-signing-secret-32-chars-min!!',
        'auth.frontendUrl': 'https://app.tracepulse.dev/',
      });
      const cryptoService = new CryptoService(config);

      const encrypted = cryptoService.encrypt('super-secret-token');
      expect(encrypted).toMatch(/^enc:v1:/);
      expect(encrypted).not.toContain('super-secret-token');
      expect(cryptoService.decrypt(encrypted)).toBe('super-secret-token');
      expect(cryptoService.decrypt('legacy-plaintext')).toBe('legacy-plaintext');

      expect(cryptoService.getFrontendUrl()).toBe('https://app.tracepulse.dev');
      expect(cryptoService.maskToken('rnd_secret_9876')).toBe('••••9876');

      const sig = cryptoService.signNonce('nonce-abc');
      expect(cryptoService.verifySignedState(`nonce-abc.${sig}`, 'Slack')).toBe(
        'nonce-abc',
      );
      expect(() =>
        cryptoService.verifySignedState('nonce-abc.tampered', 'Slack'),
      ).toThrow(UnauthorizedException);
      expect(() =>
        cryptoService.verifySignedState('malformed', 'Vercel'),
      ).toThrow(UnauthorizedException);
    });
  });

  describe('ProjectAuthorizationService', () => {
    let mockPrisma: any;
    let authz: ProjectAuthorizationService;

    beforeEach(() => {
      mockPrisma = {
        project: {
          findUnique: vi.fn(),
          findFirst: vi.fn(),
          findMany: vi.fn(),
        },
      };
      authz = new ProjectAuthorizationService(mockPrisma);
    });

    it('enforces ownership on explicit projectId and falls back to earliest owned project when omitted', async () => {
      mockPrisma.project.findUnique.mockResolvedValueOnce(null);
      await expect(
        authz.verifyProjectOwnership('missing', 'user-1'),
      ).rejects.toThrow(NotFoundException);

      mockPrisma.project.findUnique.mockResolvedValueOnce({
        id: 'proj-2',
        ownerId: 'user-2',
      });
      await expect(
        authz.verifyProjectOwnership('proj-2', 'user-1'),
      ).rejects.toThrow(ForbiddenException);

      mockPrisma.project.findFirst.mockResolvedValueOnce({
        id: 'proj-1',
        ownerId: 'user-1',
      });
      const resolved = await authz.resolveOwnedProject('user-1');
      expect(resolved?.id).toBe('proj-1');
    });

    it('isolates ClickHouse scope to owned projects and includes legacy default only for default project', async () => {
      mockPrisma.project.findFirst.mockResolvedValueOnce({ id: 'proj-default' });
      mockPrisma.project.findMany.mockResolvedValueOnce([
        { id: 'proj-user', slug: 'user-app' },
      ]);

      const scope = await authz.resolveUserProjectScope('user-1');
      expect(scope).toEqual({
        projectIds: ['proj-user'],
        includeLegacyDefault: false,
      });
    });
  });

  describe('LlmClientService', () => {
    const originalFetch = global.fetch;

    afterEach(() => {
      global.fetch = originalFetch;
      vi.restoreAllMocks();
    });

    it('retries transient 503 responses on Gemini and falls back to Groq when Gemini exhausts retries', async () => {
      const config = new ConfigService({
        GEMINI_API_KEY: 'gem-key',
        GROQ_API_KEY: 'groq-key',
      });
      const client = new LlmClientService(config);

      global.fetch = vi
        .fn()
        // Gemini attempt 1 -> 503
        .mockResolvedValueOnce(new Response('busy', { status: 503 }))
        // Gemini attempt 2 -> 503
        .mockResolvedValueOnce(new Response('still busy', { status: 503 }))
        // Groq fallback -> 200
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              choices: [{ message: { content: 'Groq diagnosis answer' } }],
            }),
            { status: 200 },
          ),
        ) as any;

      const res = await client.generateContent({
        systemInstruction: 'You are SRE.',
        messages: [{ role: 'user', content: 'Diagnose checkout failure' }],
        maxRetries: 1,
      });

      expect(res.provider).toBe('groq');
      expect(res.text).toBe('Groq diagnosis answer');
      expect(global.fetch).toHaveBeenCalledTimes(3);
    });

    it('does not retry non-retryable 400 client errors when no fallback provider exists', async () => {
      const config = new ConfigService({
        GEMINI_API_KEY: 'gem-key',
      });
      const client = new LlmClientService(config);

      global.fetch = vi
        .fn()
        .mockResolvedValueOnce(new Response('bad request', { status: 400 })) as any;

      await expect(
        client.generateContent({
          messages: [{ role: 'user', content: 'Hello' }],
          maxRetries: 2,
        }),
      ).rejects.toThrow('Gemini HTTP 400');
      expect(global.fetch).toHaveBeenCalledTimes(1);
    });
  });
});
