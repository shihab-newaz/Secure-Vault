import { describe, expect, it } from 'vitest';

import {
  DEFAULT_PASSPHRASE,
  generatePassphrase,
  generatePassword,
  passphraseBits,
  passwordBits,
  randomBelow,
} from '../src/renderer/lib/generator';
import { WORDS } from '../src/renderer/lib/wordlist';

describe('password generator', () => {
  it('uses every chosen character set and the requested length', () => {
    for (let i = 0; i < 200; i++) {
      const pw = generatePassword({ length: 16, lowercase: true, uppercase: true, digits: true, symbols: true });
      expect(pw).toHaveLength(16);
      expect(pw).toMatch(/[a-z]/);
      expect(pw).toMatch(/[A-Z]/);
      expect(pw).toMatch(/[2-9]/);
      expect(pw).toMatch(/[!#$%&*+\-=?@^_~]/);
    }
  });

  it('leaves out ambiguous characters and unchosen sets', () => {
    const pw = generatePassword({ length: 128, lowercase: true, uppercase: false, digits: true, symbols: false });
    expect(pw).toMatch(/^[a-km-z2-9]+$/);
  });

  it('refuses when no set is chosen and clamps the length', () => {
    expect(() => generatePassword({ length: 20, lowercase: false, uppercase: false, digits: false, symbols: false })).toThrow();
    expect(generatePassword({ length: 2, lowercase: true, uppercase: false, digits: false, symbols: false })).toHaveLength(8);
    expect(generatePassword({ length: 999, lowercase: true, uppercase: false, digits: false, symbols: false })).toHaveLength(128);
  });

  it('builds passphrases from the EFF list', () => {
    expect(WORDS).toHaveLength(7776);
    const phrase = generatePassphrase(DEFAULT_PASSPHRASE).split('-');
    expect(phrase).toHaveLength(6);
    for (const word of phrase) expect(WORDS).toContain(word);
    expect(generatePassphrase({ words: 5, separator: ' ', capitalize: true, includeNumber: true })).toMatch(
      /^([A-Z][a-z-]*\d? ){4}[A-Z][a-z-]*\d?$/,
    );
  });

  it('estimates strength', () => {
    expect(passphraseBits(DEFAULT_PASSPHRASE)).toBe(77);
    expect(passwordBits({ length: 20, lowercase: true, uppercase: false, digits: false, symbols: false })).toBe(92);
  });

  it('draws numbers without bias', () => {
    // A source that returns a value in the biased tail first, then 5.
    const values = [2 ** 32 - 1, 5];
    const fake = (buf: Uint32Array<ArrayBuffer>) => {
      buf[0] = values.shift()!;
      return buf;
    };
    expect(randomBelow(3, fake)).toBe(2);
  });
});
