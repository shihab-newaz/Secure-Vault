'use strict';

// Keeps the vault's AES-256 key on disk only in OS-protected form.
//
// The key is generated once, wrapped with Electron's safeStorage (macOS Keychain,
// Windows DPAPI, or libsecret/kwallet on Linux), and written to the user-data
// directory with 0600 permissions. It is unwrapped at launch and handed to the Go
// sidecar over stdin, so it never appears in an environment variable or on disk
// in plaintext.

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const KEY_FILE = 'vault-key.bin';
const DB_FILE = 'vault.db';

class KeystoreError extends Error {}

/**
 * @param {import('electron').SafeStorage} safeStorage
 * @param {string} dataDir
 * @param {{ allowWeakKeystore?: boolean, platform?: string }} [opts]
 * @returns {Promise<string>} base64-encoded 32-byte key
 */
async function loadOrCreateVaultKey(safeStorage, dataDir, opts = {}) {
  const platform = opts.platform || process.platform;

  if (!(await safeStorage.isAsyncEncryptionAvailable())) {
    throw new KeystoreError(
      'The operating system keychain is not available, so SecureVault cannot protect its encryption key.',
    );
  }
  if (platform === 'linux' && typeof safeStorage.getSelectedStorageBackend === 'function') {
    const backend = safeStorage.getSelectedStorageBackend();
    // "basic_text" means Chromium fell back to a hard-coded password: no real protection.
    if (backend === 'basic_text' && !opts.allowWeakKeystore) {
      throw new KeystoreError(
        'No Secret Service keyring (GNOME Keyring or KWallet) was found. Install and unlock one, ' +
          'or set SECUREVAULT_ALLOW_WEAK_KEYSTORE=1 to accept an unprotected key.',
      );
    }
  }

  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const keyPath = path.join(dataDir, KEY_FILE);
  const dbPath = path.join(dataDir, DB_FILE);

  if (fs.existsSync(keyPath)) {
    let unwrapped;
    try {
      unwrapped = await safeStorage.decryptStringAsync(fs.readFileSync(keyPath));
    } catch (err) {
      throw new KeystoreError(`The vault key could not be unlocked by the OS keychain: ${err.message}`);
    }
    const key = unwrapped.result;
    if (Buffer.from(key, 'base64').length !== 32) {
      throw new KeystoreError('The stored vault key is corrupt.');
    }
    if (unwrapped.shouldReEncrypt) {
      // The OS keychain rotated its wrapping key; rewrap so the file stays current.
      writeAtomic(keyPath, await safeStorage.encryptStringAsync(key));
    }
    return key;
  }

  // Never silently mint a new key for an existing vault: its data would become unreadable.
  if (fs.existsSync(dbPath)) {
    throw new KeystoreError(
      `A vault database exists at ${dbPath} but its key file is missing. Restore ${KEY_FILE} from backup.`,
    );
  }

  const key = crypto.randomBytes(32).toString('base64');
  const wrapped = await safeStorage.encryptStringAsync(key);
  fs.writeFileSync(keyPath, wrapped, { mode: 0o600, flag: 'wx' });
  return key;
}

function writeAtomic(file, data) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, data, { mode: 0o600 });
  fs.renameSync(tmp, file);
}

module.exports = { loadOrCreateVaultKey, KeystoreError, KEY_FILE, DB_FILE };
