import { describe, it, expect } from 'vitest';
import * as crypto from 'crypto';
import { generateApiKey, hashApiKey } from './api-key.util';

describe('API Key Utility', () => {
  describe('generateApiKey', () => {
    it('generates a secret token starting with tp_live_', () => {
      const { rawKey, keyHash, prefix } = generateApiKey();

      expect(rawKey).toMatch(/^tp_live_[a-f0-9]{32}$/);
      expect(prefix).toMatch(/^tp_live_[a-f0-9]{8}\.\.\.$/);
      expect(keyHash).toHaveLength(64); // SHA-256 hex string
    });

    it('generates unique random tokens on successive calls', () => {
      const key1 = generateApiKey();
      const key2 = generateApiKey();

      expect(key1.rawKey).not.toBe(key2.rawKey);
      expect(key1.keyHash).not.toBe(key2.keyHash);
    });

    it('produces a keyHash that matches crypto sha256 output', () => {
      const { rawKey, keyHash } = generateApiKey();
      const expectedHash = crypto.createHash('sha256').update(rawKey).digest('hex');

      expect(keyHash).toBe(expectedHash);
    });
  });

  describe('hashApiKey', () => {
    it('deterministically hashes the given key', () => {
      const key = 'tp_live_abcdef0123456789abcdef0123456789';
      const hash1 = hashApiKey(key);
      const hash2 = hashApiKey(key);

      expect(hash1).toBe(hash2);
      expect(hash1).toBe(crypto.createHash('sha256').update(key).digest('hex'));
    });

    it('trims whitespace before hashing', () => {
      const key = 'tp_live_12345678901234567890123456789012';
      const hashWithSpaces = hashApiKey(`  ${key}  \n`);
      const hashClean = hashApiKey(key);

      expect(hashWithSpaces).toBe(hashClean);
    });
  });
});
