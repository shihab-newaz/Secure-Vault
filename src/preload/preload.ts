// The only bridge between the sandboxed UI and the main process. It exposes one
// method per Vault call and nothing else: no Node.js or Electron objects reach the page.
//
// Sandboxed preloads cannot load local modules, so this file imports types only.

import { contextBridge, ipcRenderer } from 'electron';
import type { LockReason, SecureVaultBridge, VaultMethod } from '../shared/api';

// Must match VAULT_METHODS in shared/api.ts; a test checks this.
const METHODS: readonly VaultMethod[] = [
  'getState',
  'create',
  'unlock',
  'lock',
  'recover',
  'changePassword',
  'regenerateRecoveryCodes',
  'recoveryCodesRemaining',
  'saveRecoveryCodes',
  'listCredentials',
  'createCredential',
  'updateCredential',
  'deleteCredential',
  'revealField',
  'copyField',
  'listActivity',
  'backup',
  'restore',
  'importFile',
  'deleteVault',
];

const bridge: Record<string, unknown> = {
  platform: process.platform,
  onLocked(listener: (reason: LockReason) => void) {
    const handler = (_event: unknown, reason: LockReason) => listener(reason);
    ipcRenderer.on('vault:locked', handler);
    return () => {
      ipcRenderer.removeListener('vault:locked', handler);
    };
  },
};
for (const method of METHODS) {
  bridge[method] = (...args: unknown[]) => ipcRenderer.invoke(`vault:${method}`, ...args);
}

contextBridge.exposeInMainWorld('securevault', Object.freeze(bridge as unknown as SecureVaultBridge));
