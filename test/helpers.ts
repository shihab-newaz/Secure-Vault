import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach } from 'vitest';

import { Vault } from '../src/main/vault/vault';
import type { ScryptParams } from '../src/main/vault/crypto';
import type { CredentialInput } from '../src/shared/api';

/** Real scrypt, but cheap enough for tests. */
export const FAST_KDF: ScryptParams = { alg: 'scrypt', N: 2 ** 10, r: 8, p: 1 };

export const PASSWORD = 'correct horse battery staple';

const dirs: string[] = [];
const vaults: Vault[] = [];
afterEach(() => {
  // Windows cannot delete a database file that is still open.
  for (const vault of vaults.splice(0)) vault.close();
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

export function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'securevault-test-'));
  dirs.push(dir);
  return dir;
}

export function newVault(dir = tempDir(), name = 'vault.securevault'): Vault {
  const vault = new Vault(path.join(dir, name), { passwordKdf: FAST_KDF, recoveryKdf: FAST_KDF });
  vaults.push(vault);
  return vault;
}

export const github: CredentialInput = {
  type: 'website',
  name: 'GitHub',
  fields: { url: 'https://github.com', username: 'octocat', password: 'hunter2-very-secret', notes: 'work account' },
};

export const stripe: CredentialInput = {
  type: 'api',
  name: 'Stripe live',
  fields: { provider: 'Stripe', api_key: 'pk_live_abc', api_secret: 'sk_live_zyx987' },
};
