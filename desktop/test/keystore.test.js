'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { loadOrCreateVaultKey, KeystoreError, KEY_FILE, DB_FILE } = require('../src/keystore');

// Reversible stand-in for Electron's safeStorage.
function fakeSafeStorage({ available = true, backend = 'gnome_libsecret' } = {}) {
  return {
    isAsyncEncryptionAvailable: async () => available,
    getSelectedStorageBackend: () => backend,
    encryptStringAsync: async (s) => Buffer.from(`wrapped:${s}`),
    decryptStringAsync: async (b) => {
      const s = b.toString();
      if (!s.startsWith('wrapped:')) throw new Error('bad blob');
      return { result: s.slice('wrapped:'.length), shouldReEncrypt: false };
    },
  };
}

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'sv-keystore-'));

test('creates a 32-byte key once and reuses it', async () => {
  const dir = tmp();
  const ss = fakeSafeStorage();
  const k1 = await loadOrCreateVaultKey(ss, dir, { platform: 'linux' });
  assert.equal(Buffer.from(k1, 'base64').length, 32);
  const onDisk = fs.readFileSync(path.join(dir, KEY_FILE)).toString();
  assert.ok(!onDisk.includes(k1) || onDisk.startsWith('wrapped:'), 'key is stored wrapped');
  if (process.platform !== 'win32') {
    assert.equal(fs.statSync(path.join(dir, KEY_FILE)).mode & 0o777, 0o600);
  }
  assert.equal(await loadOrCreateVaultKey(ss, dir, { platform: 'linux' }), k1);
});

test('refuses when the OS keychain is unavailable', async () => {
  await assert.rejects(() => loadOrCreateVaultKey(fakeSafeStorage({ available: false }), tmp()), KeystoreError);
});

test('refuses the Linux plaintext fallback unless explicitly allowed', async () => {
  const ss = fakeSafeStorage({ backend: 'basic_text' });
  await assert.rejects(() => loadOrCreateVaultKey(ss, tmp(), { platform: 'linux' }), KeystoreError);
  await assert.doesNotReject(() => loadOrCreateVaultKey(ss, tmp(), { platform: 'linux', allowWeakKeystore: true }));
});

test('never mints a new key for an existing database', async () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, DB_FILE), '');
  await assert.rejects(() => loadOrCreateVaultKey(fakeSafeStorage(), dir, { platform: 'linux' }), /key file is missing/);
});

test('rejects a key file the keychain cannot unwrap', async () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, KEY_FILE), 'garbage');
  await assert.rejects(() => loadOrCreateVaultKey(fakeSafeStorage(), dir, { platform: 'linux' }), KeystoreError);
});

test('an unwrap failure explains the likely cause for each OS', async () => {
  const cases = { darwin: /Always Allow/, win32: /Local State/, linux: /keyring/ };
  for (const [platform, hint] of Object.entries(cases)) {
    const dir = tmp();
    fs.writeFileSync(path.join(dir, KEY_FILE), 'garbage');
    await assert.rejects(
      () => loadOrCreateVaultKey(fakeSafeStorage(), dir, { platform }),
      (err) => err instanceof KeystoreError && err.code === 'UNWRAP_FAILED' && hint.test(err.message),
    );
  }
});
