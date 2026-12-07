import type { ActivityEntry } from '../../shared/api';
import { CREDENTIAL_SPECS, type CredentialType } from '../../shared/credentials';

const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

export const formatDateTime = (iso: string) => dateTime.format(new Date(iso));
export const formatDate = (iso: string) => date.format(new Date(iso));

const LOCK_REASONS: Record<string, string> = {
  manual: 'Locked',
  idle: 'Locked after 5 idle minutes',
  'screen-locked': 'Locked when the screen locked',
  suspend: 'Locked when the computer slept',
  quit: 'Locked when the app closed',
};

/** A field's label, falling back to a readable version of its key. */
export function fieldLabel(type: CredentialType | null, key: string): string {
  const spec = type ? CREDENTIAL_SPECS[type].fields.find((f) => f.key === key) : undefined;
  return (spec?.label ?? key.replace(/_/g, ' ')).toLowerCase();
}

export function describeActivity(entry: ActivityEntry, type: CredentialType | null): string {
  const field = typeof entry.detail?.field === 'string' ? fieldLabel(type, entry.detail.field) : 'secret';
  switch (entry.event) {
    case 'VAULT_CREATED':
      return 'Vault created';
    case 'UNLOCKED':
      return 'Unlocked';
    case 'UNLOCK_FAILED':
      return 'Wrong master password entered';
    case 'LOCKED':
      return LOCK_REASONS[String(entry.detail?.reason)] ?? 'Locked';
    case 'RECOVERY_CODE_USED':
      return 'Unlocked with a recovery code and set a new master password';
    case 'RECOVERY_FAILED':
      return 'Wrong recovery code entered';
    case 'PASSWORD_CHANGED':
      return 'Master password changed';
    case 'RECOVERY_CODES_REGENERATED':
      return 'Recovery codes replaced';
    case 'CREDENTIAL_CREATED':
      return 'Added';
    case 'CREDENTIAL_UPDATED':
      return 'Edited';
    case 'CREDENTIAL_DELETED':
      return 'Deleted';
    case 'SECRET_REVEALED':
      return `Revealed ${field}`;
    case 'SECRET_COPIED':
      return `Copied ${field}`;
    case 'BACKUP_CREATED':
      return 'Backup saved';
    case 'VAULT_RESTORED':
      return 'Restored from a backup';
    case 'CREDENTIALS_IMPORTED': {
      const n = Number(entry.detail?.imported ?? 0);
      return `Imported ${n} credential${n === 1 ? '' : 's'} from ${entry.detail?.format ?? 'a file'}`;
    }
  }
}

/** True for events that point at a problem the owner may want to look into. */
export const isWarning = (entry: ActivityEntry) => entry.event === 'UNLOCK_FAILED' || entry.event === 'RECOVERY_FAILED';
