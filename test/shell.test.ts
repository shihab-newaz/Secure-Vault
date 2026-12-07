import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

import { isAppUrl, resolveAppFile } from '../src/main/appUrl';
import { IDLE_LOCK_SECONDS, startAutoLock } from '../src/main/autoLock';
import { normalizeRecoveryCode } from '../src/main/vault/recoveryCodes';
import { open, seal, randomKey, assertScryptParams } from '../src/main/vault/crypto';

describe('app:// URLs', () => {
  const root = path.resolve('/srv/ui');

  it('serves files from the UI folder only', () => {
    expect(resolveAppFile('app://securevault/', root)).toEqual({ file: path.join(root, 'index.html'), mime: 'text/html; charset=utf-8' });
    expect(resolveAppFile('app://securevault/assets/index-abc.js', root)?.file).toBe(path.join(root, 'assets', 'index-abc.js'));
    // Dot segments, plain or percent-encoded, are normalized away by URL parsing.
    expect(resolveAppFile('app://securevault/../index.html', root)?.file).toBe(path.join(root, 'index.html'));
    expect(resolveAppFile('app://securevault/%2e%2e/%2e%2e/etc/passwd.html', root)?.file).toBe(
      path.join(root, 'etc', 'passwd.html'),
    );
    for (const url of [
      'app://securevault/..%5C..%5Cwindows.html',
      'app://other/index.html',
      'https://securevault/index.html',
      'app://securevault/notes.txt',
    ]) {
      expect(resolveAppFile(url, root)).toBeNull();
    }
  });

  it('recognizes only its own origin', () => {
    expect(isAppUrl('app://securevault/index.html')).toBe(true);
    expect(isAppUrl('app://securevault.evil/')).toBe(false);
    expect(isAppUrl('not a url')).toBe(false);
  });
});

describe('auto-lock', () => {
  function fakePower(idleSeconds: number) {
    const listeners: Record<string, () => void> = {};
    return {
      listeners,
      getSystemIdleTime: () => idleSeconds,
      on: (event: 'lock-screen' | 'suspend', listener: () => void) => {
        listeners[event] = listener;
      },
    };
  }

  it('locks after five idle minutes, on screen lock and on sleep', () => {
    vi.useFakeTimers();
    try {
      const lock = vi.fn();
      const idle = fakePower(IDLE_LOCK_SECONDS);
      const timer = startAutoLock(idle, lock);
      vi.advanceTimersByTime(15_000);
      expect(lock).toHaveBeenCalledWith('idle');
      clearInterval(timer);

      const busyLock = vi.fn();
      const busy = fakePower(IDLE_LOCK_SECONDS - 1);
      const busyTimer = startAutoLock(busy, busyLock);
      vi.advanceTimersByTime(60_000);
      expect(busyLock).not.toHaveBeenCalled();
      busy.listeners['lock-screen']();
      busy.listeners['suspend']();
      expect(busyLock.mock.calls).toEqual([['screen-locked'], ['suspend']]);
      clearInterval(busyTimer);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('crypto', () => {
  it('fails to open with the wrong key or context', () => {
    const key = randomKey();
    const sealed = seal(key, Buffer.from('secret'), 'ctx');
    expect(open(key, sealed, 'ctx').toString()).toBe('secret');
    expect(() => open(key, sealed, 'other')).toThrow();
    expect(() => open(randomKey(), sealed, 'ctx')).toThrow();
    const flipped = Buffer.from(sealed);
    flipped[flipped.length - 1] ^= 1;
    expect(() => open(key, flipped, 'ctx')).toThrow();
  });

  it('accepts only bounded scrypt settings', () => {
    expect(() => assertScryptParams({ alg: 'scrypt', N: 2 ** 17, r: 8, p: 1 })).not.toThrow();
    for (const bad of [{ alg: 'scrypt', N: 2 ** 21, r: 8, p: 1 }, { alg: 'scrypt', N: 1000, r: 8, p: 1 }, { alg: 'pbkdf2' }, null]) {
      expect(() => assertScryptParams(bad)).toThrow();
    }
  });

  it('normalizes recovery codes', () => {
    expect(normalizeRecoveryCode(' abcd-efgh-jkmn-pqrs ')).toBe('ABCDEFGHJKMNPQRS');
    expect(normalizeRecoveryCode('ABCD-EFGH-JKMN-PQR0')).toBeNull();
    expect(normalizeRecoveryCode('ABCD')).toBeNull();
  });
});
