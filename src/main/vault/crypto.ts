// Every cryptographic operation in SecureVault. Only Electron's built-in node:crypto
// is used: AES-256-GCM for encryption and scrypt for turning secrets into keys.

import { createCipheriv, createDecipheriv, randomBytes, scrypt as scryptCallback } from 'node:crypto';

export const KEY_LENGTH = 32;
const IV_LENGTH = 12;
const TAG_LENGTH = 16;
const FORMAT_VERSION = 1;

export interface ScryptParams {
  alg: 'scrypt';
  N: number;
  r: number;
  p: number;
}

/** For the Master Password: 128 MiB, about 0.4 s on a laptop (OWASP's scrypt guidance). */
export const PASSWORD_KDF: ScryptParams = { alg: 'scrypt', N: 2 ** 17, r: 8, p: 1 };
/** Recovery Codes carry 80 random bits, so a lighter cost is still far out of reach. */
export const RECOVERY_KDF: ScryptParams = { alg: 'scrypt', N: 2 ** 15, r: 8, p: 1 };

export class DecryptionError extends Error {
  constructor() {
    super('Decryption failed');
    this.name = 'DecryptionError';
  }
}

/**
 * Rejects parameters outside a sane range, so a crafted vault file cannot make
 * Unlock allocate gigabytes or skip the work factor.
 */
export function assertScryptParams(value: unknown): asserts value is ScryptParams {
  const p = value as Partial<ScryptParams> | null;
  const ok =
    !!p &&
    p.alg === 'scrypt' &&
    Number.isInteger(p.N) &&
    Number.isInteger(p.r) &&
    Number.isInteger(p.p) &&
    (p.N as number) >= 2 ** 10 &&
    (p.N as number) <= 2 ** 20 &&
    ((p.N as number) & ((p.N as number) - 1)) === 0 &&
    (p.r as number) >= 1 &&
    (p.r as number) <= 16 &&
    (p.p as number) >= 1 &&
    (p.p as number) <= 4;
  if (!ok) throw new Error('Unsupported key derivation parameters');
}

export function deriveKey(secret: string, salt: Buffer, params: ScryptParams): Promise<Buffer> {
  assertScryptParams(params);
  const maxmem = 128 * params.N * params.r * 2;
  return new Promise((resolve, reject) => {
    scryptCallback(secret.normalize('NFC'), salt, KEY_LENGTH, { N: params.N, r: params.r, p: params.p, maxmem }, (err, key) =>
      err ? reject(err) : resolve(key),
    );
  });
}

export function randomKey(): Buffer {
  return randomBytes(KEY_LENGTH);
}

export function randomSalt(): Buffer {
  return randomBytes(16);
}

/**
 * Encrypts with AES-256-GCM. The output is `version || iv || ciphertext || tag`.
 * `context` is authenticated but not stored: decrypting with a different context
 * fails, which stops a ciphertext from being moved to another row or purpose.
 */
export function seal(key: Buffer, plaintext: Buffer, context: string): Buffer {
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(context, 'utf8'));
  const body = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return Buffer.concat([Buffer.from([FORMAT_VERSION]), iv, body, cipher.getAuthTag()]);
}

export function open(key: Buffer, sealed: Uint8Array, context: string): Buffer {
  const data = Buffer.from(sealed);
  if (data.length < 1 + IV_LENGTH + TAG_LENGTH || data[0] !== FORMAT_VERSION) throw new DecryptionError();
  const iv = data.subarray(1, 1 + IV_LENGTH);
  const tag = data.subarray(data.length - TAG_LENGTH);
  const body = data.subarray(1 + IV_LENGTH, data.length - TAG_LENGTH);
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAAD(Buffer.from(context, 'utf8'));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(body), decipher.final()]);
  } catch {
    throw new DecryptionError();
  }
}
