import { WORDS } from './wordlist';

export interface PasswordOptions {
  length: number;
  lowercase: boolean;
  uppercase: boolean;
  digits: boolean;
  symbols: boolean;
}

export interface PassphraseOptions {
  words: number;
  separator: string;
  capitalize: boolean;
  includeNumber: boolean;
}

const SETS = {
  lowercase: 'abcdefghijkmnopqrstuvwxyz',
  uppercase: 'ABCDEFGHJKLMNPQRSTUVWXYZ',
  digits: '23456789',
  symbols: '!#$%&*+-=?@^_~',
} as const;

export const DEFAULT_PASSWORD: PasswordOptions = { length: 24, lowercase: true, uppercase: true, digits: true, symbols: true };
export const DEFAULT_PASSPHRASE: PassphraseOptions = { words: 6, separator: '-', capitalize: false, includeNumber: false };

/** A uniform random integer in [0, max), without modulo bias. */
type RandomSource = (buf: Uint32Array<ArrayBuffer>) => Uint32Array<ArrayBuffer>;

export function randomBelow(max: number, random: RandomSource = (b) => crypto.getRandomValues(b)): number {
  if (!Number.isInteger(max) || max <= 0 || max > 2 ** 32) throw new RangeError('max out of range');
  const limit = 2 ** 32 - (2 ** 32 % max);
  const buf = new Uint32Array(1);
  for (;;) {
    random(buf);
    if (buf[0] < limit) return buf[0] % max;
  }
}

function pick(chars: string): string {
  return chars[randomBelow(chars.length)];
}

function shuffle<T>(items: T[]): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = randomBelow(i + 1);
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

/** A random password that contains at least one character from each chosen set. */
export function generatePassword(options: PasswordOptions): string {
  const sets = (Object.keys(SETS) as (keyof typeof SETS)[]).filter((k) => options[k]).map((k) => SETS[k]);
  if (sets.length === 0) throw new Error('Choose at least one kind of character.');
  const length = Math.min(Math.max(Math.trunc(options.length), Math.max(sets.length, 8)), 128);
  const all = sets.join('');
  const chars = sets.map(pick);
  while (chars.length < length) chars.push(pick(all));
  return shuffle(chars).join('');
}

export function generatePassphrase(options: PassphraseOptions): string {
  const count = Math.min(Math.max(Math.trunc(options.words), 4), 12);
  const words = Array.from({ length: count }, () => {
    const word = WORDS[randomBelow(WORDS.length)];
    return options.capitalize ? word[0].toUpperCase() + word.slice(1) : word;
  });
  if (options.includeNumber) {
    const i = randomBelow(words.length);
    words[i] = `${words[i]}${randomBelow(10)}`;
  }
  return words.join(options.separator);
}

/** Bits of entropy, rounded down, for showing how strong a generated value is. */
export function passwordBits(options: PasswordOptions): number {
  const pool = (Object.keys(SETS) as (keyof typeof SETS)[]).filter((k) => options[k]).reduce((n, k) => n + SETS[k].length, 0);
  return pool ? Math.floor(options.length * Math.log2(pool)) : 0;
}

export function passphraseBits(options: PassphraseOptions): number {
  return Math.floor(options.words * Math.log2(WORDS.length) + (options.includeNumber ? Math.log2(10 * options.words) : 0));
}
