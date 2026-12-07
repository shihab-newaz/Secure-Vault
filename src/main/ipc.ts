// The only way the UI reaches the Vault. Every call is checked for its sender and
// its arguments, because the main process must not trust the renderer.

import { VAULT_METHODS, type CredentialInput, type ErrorCode, type Result, type VaultMethod } from '../shared/api';
import type { Vault } from './vault/vault';
import { VaultError } from './vault/errors';

export interface FileFilter {
  name: string;
  extensions: string[];
}

/** Everything the handlers need from Electron, so they can be tested without it. */
export interface IpcDeps {
  vault: Vault;
  chooseSavePath(options: { title: string; defaultName: string; filters: FileFilter[] }): Promise<string | null>;
  chooseOpenPath(options: { title: string; filters: FileFilter[] }): Promise<string | null>;
  readTextFile(path: string): Promise<string>;
  writeTextFile(path: string, contents: string): Promise<void>;
  /** Puts a secret on the clipboard and clears it again shortly after. */
  copySecret(value: string): Promise<void>;
  /** Called after the Vault is locked or deleted, so the app can update the window. */
  onLocked(): void;
}

type Handler = (...args: unknown[]) => Promise<unknown>;

const MAX_PASSWORD = 1024;
const MAX_ID = 64;

function invalid(message: string): VaultError {
  return new VaultError('INVALID_INPUT', message);
}

function text(value: unknown, max: number): string {
  if (typeof value !== 'string' || value.length > max) throw invalid('Invalid argument.');
  return value;
}

function credentialInput(value: unknown): CredentialInput {
  if (!value || typeof value !== 'object') throw invalid('Missing credential.');
  const v = value as Record<string, unknown>;
  if (!v.fields || typeof v.fields !== 'object' || Array.isArray(v.fields)) throw invalid('Missing fields.');
  const fields: Record<string, string> = {};
  for (const [key, field] of Object.entries(v.fields as Record<string, unknown>)) {
    fields[text(key, 64)] = text(field, 20_000);
  }
  return { type: text(v.type, 32) as CredentialInput['type'], name: text(v.name, 1_000), fields };
}

function stringList(value: unknown, maxItems: number, maxLength: number): string[] {
  if (!Array.isArray(value) || value.length > maxItems) throw invalid('Invalid argument.');
  return value.map((item) => text(item, maxLength));
}

const BACKUP_FILTERS: FileFilter[] = [{ name: 'SecureVault backup', extensions: ['securevault'] }];

export function createHandlers(deps: IpcDeps): Record<VaultMethod, Handler> {
  const { vault } = deps;
  return {
    getState: async () => vault.getState(),
    create: async (password) => ({ recoveryCodes: await vault.create(text(password, MAX_PASSWORD)) }),
    unlock: async (password) => vault.unlock(text(password, MAX_PASSWORD)),
    lock: async () => {
      vault.lock('manual');
      deps.onLocked();
    },
    recover: async (code, newPassword) => vault.recover(text(code, 64), text(newPassword, MAX_PASSWORD)),
    changePassword: async (current, next) => vault.changePassword(text(current, MAX_PASSWORD), text(next, MAX_PASSWORD)),
    regenerateRecoveryCodes: async (password) => ({
      recoveryCodes: await vault.regenerateRecoveryCodes(text(password, MAX_PASSWORD)),
    }),
    recoveryCodesRemaining: async () => vault.recoveryCodesRemaining(),
    saveRecoveryCodes: async (codes) => {
      const list = stringList(codes, 16, 32);
      const target = await deps.chooseSavePath({
        title: 'Save recovery codes',
        defaultName: 'SecureVault recovery codes.txt',
        filters: [{ name: 'Text file', extensions: ['txt'] }],
      });
      if (!target) return false;
      const body = [
        'SecureVault recovery codes',
        '',
        'Each code unlocks your vault once if you forget your master password.',
        'Keep this file somewhere safe and offline, such as printed in a drawer.',
        '',
        ...list.map((code, i) => `${i + 1}. ${code}`),
        '',
      ].join('\n');
      await deps.writeTextFile(target, body);
      return true;
    },

    listCredentials: async () => vault.listCredentials(),
    createCredential: async (input) => vault.createCredential(credentialInput(input)),
    updateCredential: async (id, input) => vault.updateCredential(text(id, MAX_ID), credentialInput(input)),
    deleteCredential: async (id) => vault.deleteCredential(text(id, MAX_ID)),
    revealField: async (id, field) => vault.revealField(text(id, MAX_ID), text(field, 64)),
    copyField: async (id, field) => {
      await deps.copySecret(vault.copyField(text(id, MAX_ID), text(field, 64)));
    },

    listActivity: async (limit, offset) => vault.listActivity(Number(limit), Number(offset)),

    backup: async (password) => {
      const pw = text(password, MAX_PASSWORD);
      if (vault.getState() !== 'unlocked') throw new VaultError('LOCKED', 'The vault is locked.');
      const date = new Date().toISOString().slice(0, 10);
      const target = await deps.chooseSavePath({
        title: 'Back up vault',
        defaultName: `SecureVault backup ${date}.securevault`,
        filters: BACKUP_FILTERS,
      });
      if (!target) return null;
      await vault.backupTo(target, pw);
      return target;
    },
    restore: async (backupPassword, currentPassword) => {
      const backupPw = text(backupPassword, MAX_PASSWORD);
      const currentPw = currentPassword === null ? null : text(currentPassword, MAX_PASSWORD);
      const source = await deps.chooseOpenPath({ title: 'Restore from backup', filters: BACKUP_FILTERS });
      if (!source) return false;
      await vault.restoreFrom(source, backupPw, currentPw);
      return true;
    },
    importFile: async () => {
      if (vault.getState() !== 'unlocked') throw new VaultError('LOCKED', 'The vault is locked.');
      const source = await deps.chooseOpenPath({
        title: 'Import passwords',
        filters: [{ name: 'CSV export', extensions: ['csv'] }],
      });
      if (!source) return null;
      return vault.importCsv(await deps.readTextFile(source));
    },
    deleteVault: async (password) => {
      await vault.deleteVault(text(password, MAX_PASSWORD));
      deps.onLocked();
    },
  };
}

/** Runs a handler and turns its outcome into a Result the UI can read. */
export async function invoke(handler: Handler, args: unknown[]): Promise<Result<unknown>> {
  try {
    return { ok: true, value: await handler(...args) };
  } catch (err) {
    if (err instanceof VaultError) return { ok: false, error: { code: err.code, message: err.message } };
    console.error('[securevault] unexpected error', err);
    return { ok: false, error: { code: 'INTERNAL' as ErrorCode, message: 'Something went wrong. Try again.' } };
  }
}

export interface IpcMainLike {
  handle(channel: string, listener: (event: { senderFrame: { url: string } | null }, ...args: unknown[]) => unknown): void;
}

export const channelFor = (method: VaultMethod) => `vault:${method}`;

/** Registers one IPC channel per Vault method. Calls from anywhere but the app's own page are refused. */
export function registerIpc(ipcMain: IpcMainLike, deps: IpcDeps, isTrustedUrl: (url: string) => boolean): void {
  const handlers = createHandlers(deps);
  for (const method of VAULT_METHODS) {
    ipcMain.handle(channelFor(method), (event, ...args) => {
      if (!event.senderFrame || !isTrustedUrl(event.senderFrame.url)) {
        return { ok: false, error: { code: 'INTERNAL', message: 'Request refused.' } } satisfies Result<never>;
      }
      return invoke(handlers[method], args);
    });
  }
}
