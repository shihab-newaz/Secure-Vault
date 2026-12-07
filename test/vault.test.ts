import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';

import { VaultError } from '../src/main/vault/errors';
import { github, newVault, PASSWORD, stripe, tempDir } from './helpers';

async function expectCode(promise: Promise<unknown> | (() => unknown), code: string) {
  const run = typeof promise === 'function' ? Promise.resolve().then(promise) : promise;
  await expect(run).rejects.toSatisfy((err: unknown) => err instanceof VaultError && err.code === code);
}

describe('creating and unlocking', () => {
  it('starts uninitialized, then is unlocked after create', async () => {
    const vault = newVault();
    expect(vault.getState()).toBe('uninitialized');
    const codes = await vault.create(PASSWORD);
    expect(vault.getState()).toBe('unlocked');
    expect(codes).toHaveLength(8);
    for (const code of codes) expect(code).toMatch(/^[2-9A-HJ-NP-Z]{4}(-[2-9A-HJ-NP-Z]{4}){3}$/);
    expect(new Set(codes).size).toBe(8);
  });

  it('refuses a short master password', async () => {
    await expectCode(newVault().create('short'), 'WEAK_PASSWORD');
  });

  it('refuses to create a second vault over an existing one', async () => {
    const dir = tempDir();
    await newVault(dir).create(PASSWORD);
    await expectCode(newVault(dir).create(PASSWORD), 'ALREADY_INITIALIZED');
  });

  it('locks, then unlocks only with the right password', async () => {
    const dir = tempDir();
    const vault = newVault(dir);
    await vault.create(PASSWORD);
    vault.createCredential(github);
    vault.lock();
    expect(vault.getState()).toBe('locked');
    await expectCode(() => vault.listCredentials(), 'LOCKED');

    // A fresh instance, as after restarting the app.
    const reopened = newVault(dir);
    expect(reopened.getState()).toBe('locked');
    await expectCode(reopened.unlock('wrong password entirely'), 'WRONG_PASSWORD');
    await reopened.unlock(PASSWORD);
    expect(reopened.listCredentials().map((c) => c.name)).toEqual(['GitHub']);
  });

  it('records failed unlocks while locked', async () => {
    const vault = newVault();
    await vault.create(PASSWORD);
    vault.lock();
    await expectCode(vault.unlock('not the password at all'), 'WRONG_PASSWORD');
    await vault.unlock(PASSWORD);
    const events = vault.listActivity(10, 0).map((e) => e.event);
    expect(events.slice(0, 4)).toEqual(['UNLOCKED', 'UNLOCK_FAILED', 'LOCKED', 'VAULT_CREATED']);
  });
});

describe('credentials', () => {
  it('lists credentials without their secret values', async () => {
    const vault = newVault();
    await vault.create(PASSWORD);
    vault.createCredential(stripe);
    vault.createCredential(github);
    const list = vault.listCredentials();
    expect(list.map((c) => c.name)).toEqual(['GitHub', 'Stripe live']);
    const gh = list[0];
    expect(gh.fields).toEqual({ url: 'https://github.com', username: 'octocat', notes: 'work account' });
    expect(gh.secretsSet).toEqual(['password']);
    expect(JSON.stringify(list)).not.toContain('hunter2');
    expect(JSON.stringify(list)).not.toContain('sk_live');
  });

  it('reveals and copies secret fields, and logs each', async () => {
    const vault = newVault();
    await vault.create(PASSWORD);
    const { id } = vault.createCredential(github);
    expect(vault.revealField(id, 'password')).toBe('hunter2-very-secret');
    expect(vault.copyField(id, 'password')).toBe('hunter2-very-secret');
    const [copied, revealed] = vault.listActivity(2, 0);
    expect(copied).toMatchObject({ event: 'SECRET_COPIED', credentialId: id, credentialName: 'GitHub', detail: { field: 'password' } });
    expect(revealed).toMatchObject({ event: 'SECRET_REVEALED', detail: { field: 'password' } });
  });

  it('copies non-secret fields without logging them', async () => {
    const vault = newVault();
    await vault.create(PASSWORD);
    const { id } = vault.createCredential(github);
    expect(vault.copyField(id, 'username')).toBe('octocat');
    expect(vault.listActivity(1, 0)[0].event).toBe('CREDENTIAL_CREATED');
    await expectCode(() => vault.copyField(id, 'colour'), 'INVALID_INPUT');
  });

  it('only reveals secret fields', async () => {
    const vault = newVault();
    await vault.create(PASSWORD);
    const { id } = vault.createCredential(github);
    await expectCode(() => vault.revealField(id, 'username'), 'INVALID_INPUT');
    await expectCode(() => vault.revealField(id, 'nope'), 'INVALID_INPUT');
    await expectCode(() => vault.revealField('missing-id', 'password'), 'NOT_FOUND');
  });

  it('keeps a secret when an update leaves it empty', async () => {
    const vault = newVault();
    await vault.create(PASSWORD);
    const { id } = vault.createCredential(github);
    const updated = vault.updateCredential(id, {
      type: 'website',
      name: 'GitHub (work)',
      fields: { url: 'https://github.com', username: 'octo-work', password: '' },
    });
    expect(updated.name).toBe('GitHub (work)');
    expect(updated.fields).toEqual({ url: 'https://github.com', username: 'octo-work' });
    expect(vault.revealField(id, 'password')).toBe('hunter2-very-secret');

    vault.updateCredential(id, { type: 'website', name: 'GitHub', fields: { password: 'rotated' } });
    expect(vault.revealField(id, 'password')).toBe('rotated');
  });

  it('validates input', async () => {
    const vault = newVault();
    await vault.create(PASSWORD);
    const bad = [
      { ...github, name: '   ' },
      { ...github, type: 'spaceship' },
      { ...github, fields: { ...github.fields, password: '' } },
      { ...github, fields: { ...github.fields, url: 'javascript:alert(1)' } },
      { ...github, fields: { ...github.fields, colour: 'blue' } },
      { type: 'database', name: 'db', fields: { engine: 'Excel', password: 'x' } },
    ];
    for (const input of bad) await expectCode(() => vault.createCredential(input as never), 'INVALID_INPUT');
    const { id } = vault.createCredential(github);
    await expectCode(() => vault.updateCredential(id, { ...stripe }), 'INVALID_INPUT');
  });

  it('deletes credentials', async () => {
    const vault = newVault();
    await vault.create(PASSWORD);
    const { id } = vault.createCredential(github);
    vault.deleteCredential(id);
    expect(vault.listCredentials()).toEqual([]);
    expect(vault.listActivity(1, 0)[0]).toMatchObject({ event: 'CREDENTIAL_DELETED', credentialId: id, credentialName: null });
    await expectCode(() => vault.deleteCredential(id), 'NOT_FOUND');
  });
});

describe('what is stored on disk', () => {
  it('never writes names, fields or secrets in plain text', async () => {
    const vault = newVault();
    await vault.create(PASSWORD);
    vault.createCredential(github);
    vault.createCredential(stripe);
    vault.close();
    const bytes = fs.readFileSync(vault.filePath).toString('latin1');
    for (const needle of ['GitHub', 'octocat', 'hunter2', 'Stripe', 'sk_live', 'pk_live', 'work account', PASSWORD]) {
      expect(bytes).not.toContain(needle);
    }
  });

  it('refuses a credential moved onto another row', async () => {
    const vault = newVault();
    await vault.create(PASSWORD);
    const a = vault.createCredential(github);
    const b = vault.createCredential(stripe);
    vault.close();

    const db = new DatabaseSync(vault.filePath);
    const sealed = (db.prepare('SELECT sealed FROM credentials WHERE id = ?').get(a.id) as { sealed: Uint8Array }).sealed;
    db.prepare('UPDATE credentials SET sealed = ? WHERE id = ?').run(sealed, b.id);
    db.close();

    await vault.unlock(PASSWORD);
    await expectCode(() => vault.revealField(b.id, 'api_secret'), 'INTERNAL');
  });

  it('refuses key settings that would skip the work factor', async () => {
    const vault = newVault();
    await vault.create(PASSWORD);
    vault.close();
    const db = new DatabaseSync(vault.filePath);
    db.prepare("UPDATE key_slots SET kdf = ? WHERE kind = 'password'").run(JSON.stringify({ alg: 'scrypt', N: 2, r: 1, p: 1 }));
    db.close();
    await expectCode(vault.unlock(PASSWORD), 'UNSUPPORTED_FILE');
  });

  it('refuses a file that is not a vault', async () => {
    const dir = tempDir();
    const file = path.join(dir, 'vault.securevault');
    const db = new DatabaseSync(file);
    db.exec('CREATE TABLE notes (x TEXT)');
    db.close();
    await expectCode(newVault(dir).unlock(PASSWORD), 'UNSUPPORTED_FILE');
  });
});

describe('master password and recovery codes', () => {
  it('changes the master password', async () => {
    const vault = newVault();
    await vault.create(PASSWORD);
    vault.createCredential(github);
    await expectCode(vault.changePassword('wrong password entirely', 'a brand new password'), 'WRONG_PASSWORD');
    await expectCode(vault.changePassword(PASSWORD, 'short'), 'WEAK_PASSWORD');
    await vault.changePassword(PASSWORD, 'a brand new password');
    vault.lock();
    await expectCode(vault.unlock(PASSWORD), 'WRONG_PASSWORD');
    await vault.unlock('a brand new password');
    expect(vault.listCredentials()).toHaveLength(1);
  });

  it('recovers with a code, which then stops working', async () => {
    const vault = newVault();
    const codes = await vault.create(PASSWORD);
    const { id } = vault.createCredential(github);
    vault.lock();

    await expectCode(vault.recover('2222-2222-2222-2222', 'a fresh master password'), 'INVALID_RECOVERY_CODE');
    await expectCode(vault.recover('not a code', 'a fresh master password'), 'INVALID_RECOVERY_CODE');

    // Codes are accepted in lower case and without dashes.
    await vault.recover(codes[3].toLowerCase().replaceAll('-', ''), 'a fresh master password');
    expect(vault.getState()).toBe('unlocked');
    expect(vault.revealField(id, 'password')).toBe('hunter2-very-secret');
    expect(vault.recoveryCodesRemaining()).toBe(7);

    vault.lock();
    await expectCode(vault.unlock(PASSWORD), 'WRONG_PASSWORD');
    await expectCode(vault.recover(codes[3], 'another new password'), 'INVALID_RECOVERY_CODE');
    await vault.recover(codes[0], 'another new password');
    expect(vault.recoveryCodesRemaining()).toBe(6);
  });

  it('replaces every recovery code when regenerated', async () => {
    const vault = newVault();
    const oldCodes = await vault.create(PASSWORD);
    await expectCode(vault.regenerateRecoveryCodes('wrong password entirely'), 'WRONG_PASSWORD');
    const newCodes = await vault.regenerateRecoveryCodes(PASSWORD);
    expect(newCodes).toHaveLength(8);
    vault.lock();
    await expectCode(vault.recover(oldCodes[0], 'a fresh master password'), 'INVALID_RECOVERY_CODE');
    await vault.recover(newCodes[0], 'a fresh master password');
  });
});

describe('backup, restore and delete', () => {
  it('restores a backup on another computer with its master password', async () => {
    const vault = newVault();
    await vault.create(PASSWORD);
    const { id } = vault.createCredential(github);
    const backup = path.join(tempDir(), 'backup.securevault');
    await expectCode(vault.backupTo(backup, 'wrong password entirely'), 'WRONG_PASSWORD');
    await vault.backupTo(backup, PASSWORD);

    const elsewhere = newVault();
    await expectCode(elsewhere.restoreFrom(backup, 'wrong password entirely', null), 'WRONG_PASSWORD');
    expect(elsewhere.getState()).toBe('uninitialized');
    await elsewhere.restoreFrom(backup, PASSWORD, null);
    expect(elsewhere.getState()).toBe('unlocked');
    expect(elsewhere.listActivity(1, 0)[0].event).toBe('VAULT_RESTORED');
    expect(elsewhere.revealField(id, 'password')).toBe('hunter2-very-secret');
  });

  it('needs the current master password to replace an existing vault', async () => {
    const source = newVault();
    await source.create(PASSWORD);
    source.createCredential(stripe);
    const backup = path.join(tempDir(), 'backup.securevault');
    await source.backupTo(backup, PASSWORD);

    const target = newVault();
    await target.create('the other vault password');
    target.createCredential(github);
    await expectCode(target.restoreFrom(backup, PASSWORD, null), 'WRONG_PASSWORD');
    await expectCode(target.restoreFrom(backup, PASSWORD, PASSWORD), 'WRONG_PASSWORD');
    expect(target.listCredentials().map((c) => c.name)).toEqual(['GitHub']);

    await target.restoreFrom(backup, PASSWORD, 'the other vault password');
    expect(target.listCredentials().map((c) => c.name)).toEqual(['Stripe live']);
    target.lock();
    await target.unlock(PASSWORD);
  });

  it('refuses to restore a file that is not a backup', async () => {
    const notBackup = path.join(tempDir(), 'notes.securevault');
    fs.writeFileSync(notBackup, 'hello');
    await expectCode(newVault().restoreFrom(notBackup, PASSWORD, null), 'UNSUPPORTED_FILE');
  });

  it('deletes the vault with the master password', async () => {
    const vault = newVault();
    await vault.create(PASSWORD);
    await expectCode(vault.deleteVault('wrong password entirely'), 'WRONG_PASSWORD');
    await vault.deleteVault(PASSWORD);
    expect(vault.getState()).toBe('uninitialized');
    expect(fs.existsSync(vault.filePath)).toBe(false);
  });
});

describe('import', () => {
  it('imports a browser export and logs the counts', async () => {
    const vault = newVault();
    await vault.create(PASSWORD);
    const csv = 'name,url,username,password,note\nGitHub,https://github.com/login,octo,pw1,\nEmpty,https://x.test,me,,\n';
    expect(vault.importCsv(csv)).toEqual({ format: 'Chrome or Edge', imported: 1, skipped: 1 });
    expect(vault.listCredentials()[0]).toMatchObject({ name: 'GitHub', fields: { username: 'octo' } });
    expect(vault.listActivity(1, 0)[0]).toMatchObject({
      event: 'CREDENTIALS_IMPORTED',
      detail: { format: 'Chrome or Edge', imported: 1, skipped: 1 },
    });
  });

  it('refuses files it does not recognize', async () => {
    const vault = newVault();
    await vault.create(PASSWORD);
    await expectCode(() => vault.importCsv('a,b,c\n1,2,3\n'), 'UNSUPPORTED_FILE');
  });
});
