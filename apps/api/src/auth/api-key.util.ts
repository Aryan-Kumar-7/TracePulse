import * as crypto from 'crypto';

export interface GeneratedApiKey {
  rawKey: string;
  keyHash: string;
  prefix: string;
}

/**
 * Generates a cryptographically secure project ingestion token.
 * Format: tp_live_<32_random_hex>
 */
export function generateApiKey(): GeneratedApiKey {
  const randomHex = crypto.randomBytes(16).toString('hex'); // 32 hex chars
  const rawKey = `tp_live_${randomHex}`;
  const prefix = `tp_live_${randomHex.slice(0, 8)}...`;
  const keyHash = hashApiKey(rawKey);

  return { rawKey, keyHash, prefix };
}

/**
 * Returns the hex SHA-256 digest of an API key for safe database storage and lookup.
 */
export function hashApiKey(key: string): string {
  return crypto.createHash('sha256').update(key.trim()).digest('hex');
}
