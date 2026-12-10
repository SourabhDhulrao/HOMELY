import crypto from 'crypto';

const KEY_SALT = 'homely-automation-v1-salt';
const ENCRYPTED_PREFIX = 'enc:v1:';

function getEncryptionKey(): Buffer {
  const secret =
    process.env.AUTOMATION_ENCRYPTION_KEY ||
    process.env.ADMIN_SECRET_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    'homely-local-dev-encryption-fallback';
  return crypto.scryptSync(secret, KEY_SALT, 32);
}

/**
 * Encrypts sensitive integration credentials (OAuth tokens, webhook secrets) server-side using AES-256-GCM.
 */
export function encryptSecret(plaintext: string): string {
  if (!plaintext) return '';
  if (plaintext.startsWith(ENCRYPTED_PREFIX)) return plaintext;

  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return `${ENCRYPTED_PREFIX}${iv.toString('base64url')}:${authTag.toString('base64url')}:${encrypted.toString('base64url')}`;
}

/**
 * Decrypts credentials stored by encryptSecret.
 */
export function decryptSecret(payload: string | null | undefined): string {
  if (!payload) return '';
  if (!payload.startsWith(ENCRYPTED_PREFIX)) {
    return payload;
  }

  const raw = payload.slice(ENCRYPTED_PREFIX.length);
  const parts = raw.split(':');
  if (parts.length !== 3) {
    throw new Error('Malformed encrypted credential payload.');
  }

  const [ivStr, tagStr, cipherStr] = parts;
  const key = getEncryptionKey();
  const iv = Buffer.from(ivStr, 'base64url');
  const authTag = Buffer.from(tagStr, 'base64url');
  const ciphertext = Buffer.from(cipherStr, 'base64url');

  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString('utf8');
}

/**
 * Timing-safe HMAC SHA-256 signature generation & verification for n8n webhooks.
 */
export function signWebhookPayload(bodyText: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(bodyText, 'utf8').digest('hex');
}

export function verifyWebhookSignature(
  bodyText: string,
  providedSignature: string,
  secret: string
): boolean {
  if (!providedSignature || !secret) return false;
  const cleanSig = providedSignature.replace(/^sha256=/i, '').trim();
  const expected = signWebhookPayload(bodyText, secret);
  const a = Buffer.from(cleanSig, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function timingSafeSecretEquals(provided: string, expected: string): boolean {
  if (!provided || !expected) return false;
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
