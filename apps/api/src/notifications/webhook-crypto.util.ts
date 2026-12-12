/**
 * Backward-compatible re-exports from `common/crypto.util`.
 * New code should inject `CryptoService` or import from `../common/crypto.util`.
 */
export {
  encryptSecret,
  decryptSecret,
  maskUrlSecret,
  maskTokenSecret,
  encryptWebhookUrl,
  decryptWebhookUrl,
  maskWebhookUrl,
} from '../common/crypto.util';
