import { Injectable, Optional, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';
import { DEV_DEFAULT_JWT_SECRET } from '../config/auth.config';
import {
  decryptSecret,
  encryptSecret,
  maskTokenSecret,
  maskUrlSecret,
} from './crypto.util';

/**
 * Centralized cryptographic and OAuth state-signing utility service.
 * Consolidates AES-256-GCM at-rest secret encryption and HMAC-SHA256 state verification.
 */
@Injectable()
export class CryptoService {
  constructor(
    @Optional() private readonly configService?: ConfigService,
  ) {}

  private isProductionEnv(): boolean {
    return (
      this.configService?.get<string>('NODE_ENV') === 'production' ||
      this.configService?.get<string>('nodeEnv') === 'production' ||
      process.env.NODE_ENV === 'production'
    );
  }

  /**
   * Resolves the encryption secret used to protect stored tokens, webhook URLs,
   * and signing secrets at rest.
   */
  getEncryptionSecret(): string {
    const internalConfig = (this.configService as any)?.internalConfig as
      | Record<string, unknown>
      | undefined;
    const internalEnc =
      typeof internalConfig?.NOTIFICATION_ENCRYPTION_KEY === 'string'
        ? internalConfig.NOTIFICATION_ENCRYPTION_KEY.trim()
        : undefined;
    const internalJwt =
      typeof internalConfig?.['auth.jwtSecret'] === 'string'
        ? internalConfig['auth.jwtSecret'].trim()
        : undefined;

    const configured =
      internalEnc ||
      this.configService?.get<string>('NOTIFICATION_ENCRYPTION_KEY')?.trim() ||
      process.env.NOTIFICATION_ENCRYPTION_KEY?.trim() ||
      internalJwt ||
      this.configService?.get<string>('auth.jwtSecret')?.trim() ||
      process.env.JWT_SECRET?.trim();

    if (configured) {
      return configured;
    }

    if (this.isProductionEnv()) {
      throw new Error(
        'Missing required production encryption key: set NOTIFICATION_ENCRYPTION_KEY or JWT_SECRET.',
      );
    }

    return DEV_DEFAULT_JWT_SECRET;
  }

  /**
   * Resolves the HMAC secret used to sign ephemeral OAuth state tokens.
   */
  getStateSigningSecret(): string {
    const configured =
      this.configService?.get<string>('auth.jwtSecret')?.trim() ||
      process.env.JWT_SECRET?.trim();

    if (configured) {
      return configured;
    }

    if (this.isProductionEnv()) {
      throw new Error(
        'Missing required production state signing secret: set JWT_SECRET.',
      );
    }

    return DEV_DEFAULT_JWT_SECRET;
  }

  /**
   * Resolves the configured frontend base URL without a trailing slash.
   */
  getFrontendUrl(): string {
    const raw =
      this.configService?.get<string>('auth.frontendUrl')?.trim() ||
      process.env.FRONTEND_URL?.trim() ||
      process.env.WEB_APP_URL?.trim() ||
      'http://localhost:3000';
    return raw.replace(/\/+$/, '');
  }

  encrypt(plainText: string): string {
    return encryptSecret(plainText, this.getEncryptionSecret());
  }

  decrypt(storedValue: string): string {
    return decryptSecret(storedValue, this.getEncryptionSecret());
  }

  maskUrl(plainUrl: string): string {
    return maskUrlSecret(plainUrl);
  }

  maskToken(plainValue: string): string {
    return maskTokenSecret(plainValue);
  }

  signNonce(nonce: string): string {
    return crypto
      .createHmac('sha256', this.getStateSigningSecret())
      .update(nonce, 'utf8')
      .digest('hex');
  }

  /**
   * Verifies an `<nonce>.<hmac>` OAuth state token using timing-safe comparison.
   */
  verifySignedState(state: string, providerLabel = 'OAuth'): string {
    const parts = state.split('.');
    if (parts.length !== 2 || !parts[0] || !parts[1]) {
      throw new UnauthorizedException(
        `Malformed ${providerLabel} OAuth state parameter.`,
      );
    }

    const [nonce, providedSig] = parts;
    const expectedSig = this.signNonce(nonce);

    const providedBuf = Buffer.from(providedSig, 'utf8');
    const expectedBuf = Buffer.from(expectedSig, 'utf8');

    if (
      providedBuf.length !== expectedBuf.length ||
      !crypto.timingSafeEqual(providedBuf, expectedBuf)
    ) {
      throw new UnauthorizedException(
        `Invalid ${providerLabel} OAuth state signature.`,
      );
    }

    return nonce;
  }
}
