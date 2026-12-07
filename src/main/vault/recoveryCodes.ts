import { randomInt } from 'node:crypto';

// No 0/O or 1/I, so codes survive being read aloud or copied by hand.
const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const CODE_LENGTH = 16; // 16 characters x 5 bits = 80 bits
export const RECOVERY_CODE_COUNT = 8;

/** A new code such as `K9F3-XP2M-JD8R-7TQW`. */
export function generateRecoveryCode(): string {
  let raw = '';
  for (let i = 0; i < CODE_LENGTH; i++) raw += ALPHABET[randomInt(ALPHABET.length)];
  return raw.match(/.{4}/g)!.join('-');
}

/** The canonical form used for key derivation, or null if it cannot be a code. */
export function normalizeRecoveryCode(input: string): string | null {
  const raw = input.toUpperCase().replace(/[\s-]/g, '');
  if (raw.length !== CODE_LENGTH) return null;
  for (const ch of raw) if (!ALPHABET.includes(ch)) return null;
  return raw;
}
