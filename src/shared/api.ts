// The contract between the UI and the main process. The preload script exposes an
// object of this shape as `window.securevault`; every call crosses Electron IPC.

import type { CredentialType } from './credentials';

export type VaultState = 'uninitialized' | 'locked' | 'unlocked';

export type LockReason = 'manual' | 'idle' | 'screen-locked' | 'suspend' | 'quit';

export type ErrorCode =
  | 'WRONG_PASSWORD'
  | 'INVALID_RECOVERY_CODE'
  | 'WEAK_PASSWORD'
  | 'LOCKED'
  | 'NOT_INITIALIZED'
  | 'ALREADY_INITIALIZED'
  | 'NOT_FOUND'
  | 'INVALID_INPUT'
  | 'UNSUPPORTED_FILE'
  | 'INTERNAL';

export type Result<T> = { ok: true; value: T } | { ok: false; error: { code: ErrorCode; message: string } };

export interface CredentialInput {
  type: CredentialType;
  name: string;
  /** Field values by key. On update, an empty Secret Field keeps its current value. */
  fields: Record<string, string>;
}

/** A Credential without its secret values. */
export interface CredentialSummary {
  id: string;
  type: CredentialType;
  name: string;
  /** Values of the non-secret fields only. */
  fields: Record<string, string>;
  /** Keys of the Secret Fields that hold a value. */
  secretsSet: string[];
  createdAt: string;
  updatedAt: string;
}

export const ACTIVITY_EVENTS = [
  'VAULT_CREATED',
  'UNLOCKED',
  'UNLOCK_FAILED',
  'LOCKED',
  'RECOVERY_CODE_USED',
  'RECOVERY_FAILED',
  'PASSWORD_CHANGED',
  'RECOVERY_CODES_REGENERATED',
  'CREDENTIAL_CREATED',
  'CREDENTIAL_UPDATED',
  'CREDENTIAL_DELETED',
  'SECRET_REVEALED',
  'SECRET_COPIED',
  'BACKUP_CREATED',
  'VAULT_RESTORED',
  'CREDENTIALS_IMPORTED',
] as const;
export type ActivityEvent = (typeof ACTIVITY_EVENTS)[number];

export interface ActivityEntry {
  id: number;
  at: string;
  event: ActivityEvent;
  credentialId: string | null;
  /** The Credential's current name, or null if it has since been deleted. */
  credentialName: string | null;
  detail: Record<string, string | number> | null;
}

export interface ImportResult {
  format: string;
  imported: number;
  skipped: number;
}

/** What the main process implements. Methods that open a file dialog resolve to null when cancelled. */
export interface VaultApi {
  getState(): Promise<Result<VaultState>>;
  create(password: string): Promise<Result<{ recoveryCodes: string[] }>>;
  unlock(password: string): Promise<Result<void>>;
  lock(): Promise<Result<void>>;
  recover(code: string, newPassword: string): Promise<Result<void>>;
  changePassword(current: string, next: string): Promise<Result<void>>;
  regenerateRecoveryCodes(password: string): Promise<Result<{ recoveryCodes: string[] }>>;
  recoveryCodesRemaining(): Promise<Result<number>>;
  saveRecoveryCodes(codes: string[]): Promise<Result<boolean>>;

  listCredentials(): Promise<Result<CredentialSummary[]>>;
  createCredential(input: CredentialInput): Promise<Result<CredentialSummary>>;
  updateCredential(id: string, input: CredentialInput): Promise<Result<CredentialSummary>>;
  deleteCredential(id: string): Promise<Result<void>>;
  revealField(id: string, field: string): Promise<Result<string>>;
  /** Copies in the main process; the secret never reaches the UI. */
  copyField(id: string, field: string): Promise<Result<void>>;

  listActivity(limit: number, offset: number): Promise<Result<ActivityEntry[]>>;

  backup(password: string): Promise<Result<string | null>>;
  restore(backupPassword: string, currentPassword: string | null): Promise<Result<boolean>>;
  importFile(): Promise<Result<ImportResult | null>>;
  deleteVault(password: string): Promise<Result<void>>;
}

export type VaultMethod = keyof VaultApi;

export const VAULT_METHODS = [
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
] as const satisfies readonly VaultMethod[];

/** The object the preload script puts on `window`. */
export interface SecureVaultBridge extends VaultApi {
  readonly platform: string;
  onLocked(listener: (reason: LockReason) => void): () => void;
}

export const MIN_PASSWORD_LENGTH = 12;
