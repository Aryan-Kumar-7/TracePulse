import * as crypto from 'crypto';

const ENCRYPTED_PREFIX = 'enc:v1:';
const ALGORITHM = 'aes-256-gcm';

function deriveKey(secret: string): Buffer {
  return crypto.createHash('sha256').update(secret, 'utf8').digest();
}

/**
 * Encrypts a sensitive string (webhook URL, API token, signing secret) using AES-256-GCM.
 */
export function encryptSecret(plainText: string, secret: string): string {
  const iv = crypto.randomBytes(12);
  const key = deriveKey(secret);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plainText, 'utf8'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();

  return `${ENCRYPTED_PREFIX}${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

/**
 * Decrypts an AES-256-GCM encrypted string.
 * Plaintext values without the `enc:v1:` prefix are returned directly for backwards compatibility.
 */
export function decryptSecret(storedValue: string, secret: string): string {
  if (!storedValue.startsWith(ENCRYPTED_PREFIX)) {
    return storedValue;
  }

  const payload = storedValue.slice(ENCRYPTED_PREFIX.length);
  const parts = payload.split(':');
  if (parts.length !== 3) {
    throw new Error('Stored secret has invalid encrypted format.');
  }

  const [ivB64, tagB64, cipherB64] = parts;
  const iv = Buffer.from(ivB64, 'base64');
  const tag = Buffer.from(tagB64, 'base64');
  const encrypted = Buffer.from(cipherB64, 'base64');

  const key = deriveKey(secret);
  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(tag);

  const decrypted = Buffer.concat([
    decipher.update(encrypted),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

/**
 * Produces a non-sensitive preview of a webhook URL suitable for UI display.
 */
export function maskUrlSecret(plainUrl: string): string {
  try {
    const parsed = new URL(plainUrl);
    const segments = parsed.pathname.split('/').filter(Boolean);
    if (segments.length <= 1) {
      return `${parsed.origin}/••••`;
    }

    const last = segments[segments.length - 1];
    const suffix = last.length > 4 ? last.slice(-4) : last;
    return `${parsed.origin}/${segments[0]}/••••/••••${suffix}`;
  } catch {
    return '••••';
  }
}

/**
 * Produces a masked preview of an opaque token or signing secret.
 */
export function maskTokenSecret(plainValue: string): string {
  const trimmed = plainValue.trim();
  if (trimmed.length <= 4) {
    return '••••';
  }
  return `••••${trimmed.slice(-4)}`;
}

// Backward-compatible semantic aliases
export const encryptWebhookUrl = encryptSecret;
export const decryptWebhookUrl = decryptSecret;
export const maskWebhookUrl = maskUrlSecret;
