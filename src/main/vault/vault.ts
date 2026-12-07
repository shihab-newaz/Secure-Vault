// The Vault: one encrypted SQLite file, opened with the Master Password or a Recovery Code.
//
// Key hierarchy
//   vault key   random 32 bytes; encrypts every Credential (AES-256-GCM)
//   key slots   copies of the vault key, each encrypted with a key derived (scrypt)
//               from the Master Password or from one Recovery Code
//
// The vault key exists in memory only while the Vault is Unlocked. Nothing in the
// file can be read without the Master Password or a Recovery Code, so the file can
// be backed up and restored on any computer.
//
// This module has no Electron dependency so it can be tested directly.

import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import {
  ACTIVITY_EVENTS,
  MIN_PASSWORD_LENGTH,
  type ActivityEntry,
  type ActivityEvent,
  type CredentialInput,
  type CredentialSummary,
  type LockReason,
  type VaultState,
} from '../../shared/api';
import {
  CREDENTIAL_SPECS,
  fieldSpec,
  isCredentialType,
  isHttpUrl,
  MAX_FIELD_LENGTH,
  MAX_NAME_LENGTH,
  type CredentialType,
} from '../../shared/credentials';
import {
  assertScryptParams,
  DecryptionError,
  deriveKey,
  open,
  PASSWORD_KDF,
  randomKey,
  randomSalt,
  RECOVERY_KDF,
  seal,
  type ScryptParams,
} from './crypto';
import { VaultError } from './errors';
import { parseImport } from './importers';
import { generateRecoveryCode, normalizeRecoveryCode, RECOVERY_CODE_COUNT } from './recoveryCodes';

const FILE_FORMAT = 'securevault';
const SCHEMA_VERSION = '1';

const SCHEMA = `
CREATE TABLE meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
) STRICT;
CREATE TABLE key_slots (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('password', 'recovery')),
  kdf TEXT NOT NULL,
  salt BLOB NOT NULL,
  wrapped_key BLOB NOT NULL,
  created_at TEXT NOT NULL
) STRICT;
CREATE TABLE credentials (
  id TEXT PRIMARY KEY,
  sealed BLOB NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;
CREATE TABLE activity (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  event TEXT NOT NULL,
  credential_id TEXT,
  detail TEXT
) STRICT;
`;

export interface VaultOptions {
  /** Work factors; tests pass cheaper ones. */
  passwordKdf?: ScryptParams;
  recoveryKdf?: ScryptParams;
  now?: () => Date;
}

interface KeySlotRow {
  id: string;
  kind: 'password' | 'recovery';
  kdf: string;
  salt: Uint8Array;
  wrapped_key: Uint8Array;
}

interface CredentialRow {
  id: string;
  sealed: Uint8Array;
  created_at: string;
  updated_at: string;
}

interface StoredCredential {
  type: CredentialType;
  name: string;
  fields: Record<string, string>;
}

const MAX_IMPORT_BYTES = 20 * 1024 * 1024;

export class Vault {
  private db: DatabaseSync | null = null;
  private key: Buffer | null = null;
  private vaultId = '';
  private readonly passwordKdf: ScryptParams;
  private readonly recoveryKdf: ScryptParams;
  private readonly now: () => Date;

  constructor(
    readonly filePath: string,
    options: VaultOptions = {},
  ) {
    this.passwordKdf = options.passwordKdf ?? PASSWORD_KDF;
    this.recoveryKdf = options.recoveryKdf ?? RECOVERY_KDF;
    this.now = options.now ?? (() => new Date());
  }

  // ---- State ---------------------------------------------------------------

  getState(): VaultState {
    if (!fs.existsSync(this.filePath)) return 'uninitialized';
    return this.key ? 'unlocked' : 'locked';
  }

  /** Creates the Vault and leaves it Unlocked. Returns the Recovery Codes, shown once. */
  async create(password: string): Promise<string[]> {
    if (fs.existsSync(this.filePath)) throw new VaultError('ALREADY_INITIALIZED', 'A vault already exists.');
    assertStrongPassword(password);

    const vaultKey = randomKey();
    const codes = Array.from({ length: RECOVERY_CODE_COUNT }, generateRecoveryCode);
    const vaultId = randomUUID();
    const passwordSlot = await this.makeSlot('password', password, vaultKey, this.passwordKdf);
    const recoverySlots = await Promise.all(
      codes.map((code) => this.makeSlot('recovery', normalizeRecoveryCode(code)!, vaultKey, this.recoveryKdf)),
    );

    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    // Create the file with owner-only permissions before SQLite opens it.
    fs.closeSync(fs.openSync(this.filePath, 'wx', 0o600));
    const db = new DatabaseSync(this.filePath);
    try {
      db.exec('PRAGMA journal_mode = DELETE; PRAGMA secure_delete = ON;');
      db.exec(SCHEMA);
      transaction(db, () => {
        const meta = db.prepare('INSERT INTO meta (key, value) VALUES (?, ?)');
        meta.run('format', FILE_FORMAT);
        meta.run('schema_version', SCHEMA_VERSION);
        meta.run('vault_id', vaultId);
        meta.run('created_at', this.timestamp());
        for (const slot of [passwordSlot, ...recoverySlots]) insertSlot(db, slot, this.timestamp());
      });
    } catch (err) {
      db.close();
      fs.rmSync(this.filePath, { force: true });
      throw err;
    }
    this.db = db;
    this.vaultId = vaultId;
    this.key = vaultKey;
    this.record('VAULT_CREATED');
    return codes;
  }

  async unlock(password: string): Promise<void> {
    const db = this.database();
    if (this.key) return;
    const key = await this.tryPasswordSlot(db, password);
    if (!key) {
      this.record('UNLOCK_FAILED');
      throw new VaultError('WRONG_PASSWORD', 'That master password is not correct.');
    }
    this.key = key;
    this.record('UNLOCKED');
  }

  lock(reason: LockReason = 'manual'): void {
    if (!this.key) return;
    this.record('LOCKED', null, { reason });
    this.key.fill(0);
    this.key = null;
  }

  /** Unlocks with a Recovery Code, sets a new Master Password, and uses up the code. */
  async recover(code: string, newPassword: string): Promise<void> {
    const db = this.database();
    assertStrongPassword(newPassword);
    const normalized = normalizeRecoveryCode(code);
    let match: { slot: KeySlotRow; key: Buffer } | null = null;
    if (normalized) {
      const slots = db.prepare("SELECT * FROM key_slots WHERE kind = 'recovery'").all() as unknown as KeySlotRow[];
      for (const slot of slots) {
        const key = await this.unwrapSlot(slot, normalized);
        if (key) {
          match = { slot, key };
          break;
        }
      }
    }
    if (!match) {
      this.record('RECOVERY_FAILED');
      throw new VaultError('INVALID_RECOVERY_CODE', 'That recovery code is not valid or has already been used.');
    }

    const newSlot = await this.makeSlot('password', newPassword, match.key, this.passwordKdf);
    transaction(db, () => {
      db.prepare("DELETE FROM key_slots WHERE kind = 'password'").run();
      db.prepare('DELETE FROM key_slots WHERE id = ?').run(match.slot.id);
      insertSlot(db, newSlot, this.timestamp());
    });
    this.key?.fill(0);
    this.key = match.key;
    this.record('RECOVERY_CODE_USED');
  }

  async changePassword(current: string, next: string): Promise<void> {
    const db = this.database();
    this.requireUnlocked();
    await this.verifyPassword(current);
    assertStrongPassword(next);
    const slot = await this.makeSlot('password', next, this.key!, this.passwordKdf);
    transaction(db, () => {
      db.prepare("DELETE FROM key_slots WHERE kind = 'password'").run();
      insertSlot(db, slot, this.timestamp());
    });
    this.record('PASSWORD_CHANGED');
  }

  /** Replaces every Recovery Code with a new set. */
  async regenerateRecoveryCodes(password: string): Promise<string[]> {
    const db = this.database();
    this.requireUnlocked();
    await this.verifyPassword(password);
    const codes = Array.from({ length: RECOVERY_CODE_COUNT }, generateRecoveryCode);
    const slots = await Promise.all(
      codes.map((code) => this.makeSlot('recovery', normalizeRecoveryCode(code)!, this.key!, this.recoveryKdf)),
    );
    transaction(db, () => {
      db.prepare("DELETE FROM key_slots WHERE kind = 'recovery'").run();
      for (const slot of slots) insertSlot(db, slot, this.timestamp());
    });
    this.record('RECOVERY_CODES_REGENERATED');
    return codes;
  }

  recoveryCodesRemaining(): number {
    const db = this.database();
    this.requireUnlocked();
    const row = db.prepare("SELECT COUNT(*) AS n FROM key_slots WHERE kind = 'recovery'").get() as { n: number };
    return Number(row.n);
  }

  // ---- Credentials ---------------------------------------------------------

  listCredentials(): CredentialSummary[] {
    const db = this.database();
    this.requireUnlocked();
    const rows = db.prepare('SELECT * FROM credentials').all() as unknown as CredentialRow[];
    return rows
      .map((row) => summarize(row, this.readCredential(row)))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  }

  createCredential(input: CredentialInput): CredentialSummary {
    const db = this.database();
    this.requireUnlocked();
    const stored = validateInput(input, null);
    const id = randomUUID();
    const at = this.timestamp();
    db.prepare('INSERT INTO credentials (id, sealed, created_at, updated_at) VALUES (?, ?, ?, ?)').run(
      id,
      this.sealCredential(id, stored),
      at,
      at,
    );
    this.record('CREDENTIAL_CREATED', id);
    return summarize({ id, created_at: at, updated_at: at }, stored);
  }

  updateCredential(id: string, input: CredentialInput): CredentialSummary {
    const db = this.database();
    this.requireUnlocked();
    const row = this.credentialRow(id);
    const existing = this.readCredential(row);
    const stored = validateInput(input, existing);
    const at = this.timestamp();
    db.prepare('UPDATE credentials SET sealed = ?, updated_at = ? WHERE id = ?').run(this.sealCredential(id, stored), at, id);
    this.record('CREDENTIAL_UPDATED', id);
    return summarize({ ...row, updated_at: at }, stored);
  }

  deleteCredential(id: string): void {
    const db = this.database();
    this.requireUnlocked();
    this.credentialRow(id);
    db.prepare('DELETE FROM credentials WHERE id = ?').run(id);
    this.record('CREDENTIAL_DELETED', id);
  }

  revealField(id: string, field: string): string {
    const value = this.secretValue(id, field);
    this.record('SECRET_REVEALED', id, { field });
    return value;
  }

  /**
   * Returns a field's value for the caller to place on the clipboard. Any field can
   * be copied, since the UI has no clipboard access of its own; only copies of
   * Secret Fields go in the Activity Log.
   */
  copyField(id: string, field: string): string {
    this.database();
    this.requireUnlocked();
    const stored = this.readCredential(this.credentialRow(id));
    const spec = fieldSpec(stored.type, field);
    if (!spec) throw new VaultError('INVALID_INPUT', 'That field does not exist.');
    const value = stored.fields[field] ?? '';
    if (value === '') throw new VaultError('NOT_FOUND', 'That field is empty.');
    if (spec.secret) this.record('SECRET_COPIED', id, { field });
    return value;
  }

  // ---- Activity Log ----------------------------------------------------------

  listActivity(limit: number, offset: number): ActivityEntry[] {
    const db = this.database();
    this.requireUnlocked();
    const names = new Map<string, string>();
    for (const row of db.prepare('SELECT * FROM credentials').all() as unknown as CredentialRow[]) {
      names.set(row.id, this.readCredential(row).name);
    }
    const rows = db
      .prepare('SELECT * FROM activity ORDER BY id DESC LIMIT ? OFFSET ?')
      .all(clampInt(limit, 1, 500), clampInt(offset, 0, Number.MAX_SAFE_INTEGER)) as unknown as {
      id: number;
      at: string;
      event: string;
      credential_id: string | null;
      detail: string | null;
    }[];
    return rows
      .filter((r) => (ACTIVITY_EVENTS as readonly string[]).includes(r.event))
      .map((r) => ({
        id: Number(r.id),
        at: r.at,
        event: r.event as ActivityEvent,
        credentialId: r.credential_id,
        credentialName: r.credential_id ? (names.get(r.credential_id) ?? null) : null,
        detail: r.detail ? (JSON.parse(r.detail) as Record<string, string | number>) : null,
      }));
  }

  // ---- Import, Backup, Restore, Delete ---------------------------------------

  importCsv(text: string): { format: string; imported: number; skipped: number } {
    const db = this.database();
    this.requireUnlocked();
    if (text.length > MAX_IMPORT_BYTES) throw new VaultError('UNSUPPORTED_FILE', 'That file is too large to import.');
    const parsed = parseImport(text);
    if (!parsed) {
      throw new VaultError(
        'UNSUPPORTED_FILE',
        'SecureVault could not recognize that file. Import a CSV exported from Chrome, Edge, Firefox, Bitwarden or KeePassXC.',
      );
    }
    let skipped = parsed.skipped;
    const at = this.timestamp();
    const insert = db.prepare('INSERT INTO credentials (id, sealed, created_at, updated_at) VALUES (?, ?, ?, ?)');
    let imported = 0;
    transaction(db, () => {
      for (const input of parsed.credentials) {
        let stored: StoredCredential;
        try {
          stored = validateInput(input, null);
        } catch {
          skipped++;
          continue;
        }
        const id = randomUUID();
        insert.run(id, this.sealCredential(id, stored), at, at);
        imported++;
      }
    });
    const result = { format: parsed.format, imported, skipped };
    this.record('CREDENTIALS_IMPORTED', null, result);
    return result;
  }

  /** Writes an encrypted copy of the Vault to `destination`. */
  async backupTo(destination: string, password: string): Promise<void> {
    const db = this.database();
    this.requireUnlocked();
    await this.verifyPassword(password);
    if (path.resolve(destination) === path.resolve(this.filePath)) {
      throw new VaultError('INVALID_INPUT', 'Choose a different file for the backup.');
    }
    this.record('BACKUP_CREATED');
    const temp = `${destination}.${process.pid}.tmp`;
    fs.rmSync(temp, { force: true });
    try {
      db.prepare('VACUUM INTO ?').run(temp);
      fs.renameSync(temp, destination);
    } finally {
      fs.rmSync(temp, { force: true });
    }
  }

  /**
   * Replaces this Vault with a Backup and Unlocks it with the Backup's Master Password.
   * When a Vault already exists, its current Master Password is required too.
   */
  async restoreFrom(source: string, backupPassword: string, currentPassword: string | null): Promise<void> {
    if (path.resolve(source) === path.resolve(this.filePath)) {
      throw new VaultError('INVALID_INPUT', 'That file is the vault itself, not a backup.');
    }
    if (this.getState() !== 'uninitialized') {
      this.database();
      this.requireUnlocked();
      await this.verifyPassword(currentPassword ?? '');
    }

    // Check the Backup opens before touching the current Vault.
    let backup: DatabaseSync;
    try {
      backup = new DatabaseSync(source, { readOnly: true });
    } catch {
      throw new VaultError('UNSUPPORTED_FILE', 'That file is not a SecureVault backup.');
    }
    try {
      try {
        readMeta(backup);
      } catch {
        throw new VaultError('UNSUPPORTED_FILE', 'That file is not a SecureVault backup.');
      }
      if (!(await this.tryPasswordSlot(backup, backupPassword))) {
        throw new VaultError('WRONG_PASSWORD', 'That is not the master password of the backup.');
      }
    } finally {
      backup.close();
    }

    const temp = `${this.filePath}.restore.tmp`;
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    fs.copyFileSync(source, temp);
    fs.chmodSync(temp, 0o600);
    this.close();
    fs.renameSync(temp, this.filePath);

    await this.unlock(backupPassword);
    this.record('VAULT_RESTORED');
  }

  /** Permanently deletes the Vault file. */
  async deleteVault(password: string): Promise<void> {
    this.database();
    this.requireUnlocked();
    await this.verifyPassword(password);
    this.close();
    fs.rmSync(this.filePath, { force: true });
    fs.rmSync(`${this.filePath}-journal`, { force: true });
  }

  /** Locks and closes the file. */
  close(): void {
    this.key?.fill(0);
    this.key = null;
    this.db?.close();
    this.db = null;
    this.vaultId = '';
  }

  // ---- Internals -------------------------------------------------------------

  private database(): DatabaseSync {
    if (this.db) return this.db;
    if (!fs.existsSync(this.filePath)) throw new VaultError('NOT_INITIALIZED', 'There is no vault yet.');
    const db = new DatabaseSync(this.filePath);
    try {
      db.exec('PRAGMA secure_delete = ON;');
      this.vaultId = readMeta(db).vaultId;
    } catch (err) {
      db.close();
      throw err;
    }
    this.db = db;
    return db;
  }

  private requireUnlocked(): void {
    if (!this.key) throw new VaultError('LOCKED', 'The vault is locked.');
  }

  private async verifyPassword(password: string): Promise<void> {
    const key = await this.tryPasswordSlot(this.database(), password);
    if (!key) throw new VaultError('WRONG_PASSWORD', 'That master password is not correct.');
    key.fill(0);
  }

  private async tryPasswordSlot(db: DatabaseSync, password: string): Promise<Buffer | null> {
    const slot = db.prepare("SELECT * FROM key_slots WHERE kind = 'password'").get() as unknown as KeySlotRow | undefined;
    if (!slot || password === '') return null;
    return this.unwrapSlot(slot, password);
  }

  private async unwrapSlot(slot: KeySlotRow, secret: string): Promise<Buffer | null> {
    let params: unknown;
    try {
      params = JSON.parse(slot.kdf);
      assertScryptParams(params);
    } catch {
      throw new VaultError('UNSUPPORTED_FILE', 'The vault file uses settings this version cannot read.');
    }
    const kek = await deriveKey(secret, Buffer.from(slot.salt), params);
    try {
      return open(kek, slot.wrapped_key, `securevault:v1:key-slot:${slot.id}`);
    } catch (err) {
      if (err instanceof DecryptionError) return null;
      throw err;
    } finally {
      kek.fill(0);
    }
  }

  private async makeSlot(kind: KeySlotRow['kind'], secret: string, vaultKey: Buffer, params: ScryptParams): Promise<KeySlotRow> {
    const id = randomUUID();
    const salt = randomSalt();
    const kek = await deriveKey(secret, salt, params);
    try {
      return { id, kind, kdf: JSON.stringify(params), salt, wrapped_key: seal(kek, vaultKey, `securevault:v1:key-slot:${id}`) };
    } finally {
      kek.fill(0);
    }
  }

  private credentialRow(id: string): CredentialRow {
    const row = this.database().prepare('SELECT * FROM credentials WHERE id = ?').get(String(id)) as unknown as
      | CredentialRow
      | undefined;
    if (!row) throw new VaultError('NOT_FOUND', 'That credential no longer exists.');
    return row;
  }

  private credentialContext(id: string): string {
    return `securevault:v1:credential:${this.vaultId}:${id}`;
  }

  private sealCredential(id: string, stored: StoredCredential): Buffer {
    return seal(this.key!, Buffer.from(JSON.stringify(stored), 'utf8'), this.credentialContext(id));
  }

  private readCredential(row: CredentialRow): StoredCredential {
    try {
      return JSON.parse(open(this.key!, row.sealed, this.credentialContext(row.id)).toString('utf8')) as StoredCredential;
    } catch {
      throw new VaultError('INTERNAL', 'A credential in the vault is damaged and cannot be read.');
    }
  }

  private secretValue(id: string, field: string): string {
    this.database();
    this.requireUnlocked();
    const stored = this.readCredential(this.credentialRow(id));
    const spec = fieldSpec(stored.type, field);
    if (!spec?.secret) throw new VaultError('INVALID_INPUT', 'That field is not a secret field.');
    const value = stored.fields[field] ?? '';
    if (value === '') throw new VaultError('NOT_FOUND', 'That field is empty.');
    return value;
  }

  private record(event: ActivityEvent, credentialId: string | null = null, detail: Record<string, string | number> | null = null) {
    this.db
      ?.prepare('INSERT INTO activity (at, event, credential_id, detail) VALUES (?, ?, ?, ?)')
      .run(this.timestamp(), event, credentialId, detail ? JSON.stringify(detail) : null);
  }

  private timestamp(): string {
    return this.now().toISOString();
  }
}

// ---- Helpers -----------------------------------------------------------------

function assertStrongPassword(password: string): void {
  if (typeof password !== 'string' || [...password].length < MIN_PASSWORD_LENGTH) {
    throw new VaultError('WEAK_PASSWORD', `Use a master password of at least ${MIN_PASSWORD_LENGTH} characters.`);
  }
}

function readMeta(db: DatabaseSync): { vaultId: string } {
  let rows: { key: string; value: string }[];
  try {
    rows = db.prepare('SELECT key, value FROM meta').all() as unknown as { key: string; value: string }[];
  } catch {
    throw new VaultError('UNSUPPORTED_FILE', 'That file is not a SecureVault vault.');
  }
  const meta = new Map(rows.map((r) => [r.key, r.value]));
  if (meta.get('format') !== FILE_FORMAT) throw new VaultError('UNSUPPORTED_FILE', 'That file is not a SecureVault vault.');
  if (meta.get('schema_version') !== SCHEMA_VERSION) {
    throw new VaultError('UNSUPPORTED_FILE', 'That vault was made by a different version of SecureVault.');
  }
  return { vaultId: meta.get('vault_id') ?? '' };
}

function insertSlot(db: DatabaseSync, slot: KeySlotRow, at: string): void {
  db.prepare('INSERT INTO key_slots (id, kind, kdf, salt, wrapped_key, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
    slot.id,
    slot.kind,
    slot.kdf,
    slot.salt,
    slot.wrapped_key,
    at,
  );
}

function transaction(db: DatabaseSync, work: () => void): void {
  db.exec('BEGIN IMMEDIATE');
  try {
    work();
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

function summarize(row: Pick<CredentialRow, 'id' | 'created_at' | 'updated_at'>, stored: StoredCredential): CredentialSummary {
  const fields: Record<string, string> = {};
  const secretsSet: string[] = [];
  for (const spec of CREDENTIAL_SPECS[stored.type].fields) {
    const value = stored.fields[spec.key] ?? '';
    if (spec.secret) {
      if (value !== '') secretsSet.push(spec.key);
    } else if (value !== '') {
      fields[spec.key] = value;
    }
  }
  return { id: row.id, type: stored.type, name: stored.name, fields, secretsSet, createdAt: row.created_at, updatedAt: row.updated_at };
}

/**
 * Checks a Credential from the UI and returns what will be stored. With `existing`,
 * Secret Fields left empty keep their current values.
 */
function validateInput(input: CredentialInput, existing: StoredCredential | null): StoredCredential {
  const invalid = (message: string) => new VaultError('INVALID_INPUT', message);
  if (!input || typeof input !== 'object') throw invalid('Missing credential.');
  if (!isCredentialType(input.type)) throw invalid('Unknown credential type.');
  if (existing && existing.type !== input.type) throw invalid('A credential’s type cannot be changed.');
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (!name) throw invalid('Give the credential a name.');
  if (name.length > MAX_NAME_LENGTH) throw invalid(`Keep the name under ${MAX_NAME_LENGTH} characters.`);
  if (!input.fields || typeof input.fields !== 'object') throw invalid('Missing fields.');

  const fields: Record<string, string> = {};
  for (const [key, raw] of Object.entries(input.fields)) {
    const spec = fieldSpec(input.type, key);
    if (!spec) throw invalid(`Unknown field "${key}".`);
    if (typeof raw !== 'string') throw invalid(`${spec.label} must be text.`);
    if (raw.length > MAX_FIELD_LENGTH) throw invalid(`${spec.label} is too long.`);
    const value = spec.secret || spec.kind === 'multiline' ? raw : raw.trim();
    if (value === '') continue;
    if (spec.kind === 'url' && !isHttpUrl(value)) throw invalid(`${spec.label} must start with https:// or http://.`);
    if (spec.kind === 'select' && !spec.options?.includes(value)) throw invalid(`Choose a ${spec.label.toLowerCase()} from the list.`);
    fields[key] = value;
  }
  if (existing) {
    for (const spec of CREDENTIAL_SPECS[input.type].fields) {
      if (spec.secret && !fields[spec.key] && existing.fields[spec.key]) fields[spec.key] = existing.fields[spec.key];
    }
  }
  if (!CREDENTIAL_SPECS[input.type].fields.some((s) => s.secret && fields[s.key])) {
    throw invalid('Fill in at least one secret field.');
  }
  return { type: input.type, name, fields };
}

function clampInt(value: unknown, min: number, max: number): number {
  const n = Number.isFinite(value) ? Math.trunc(value as number) : min;
  return Math.min(Math.max(n, min), max);
}
