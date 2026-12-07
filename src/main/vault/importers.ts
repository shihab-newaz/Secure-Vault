// Turns another password manager's or browser's CSV export into Credentials.

import { isHttpUrl, MAX_FIELD_LENGTH, MAX_NAME_LENGTH } from '../../shared/credentials';
import type { CredentialInput } from '../../shared/api';
import { parseCsv } from './csv';

export interface ParsedImport {
  format: string;
  credentials: CredentialInput[];
  skipped: number;
}

interface LoginRow {
  name: string;
  url: string;
  username: string;
  password: string;
  notes: string;
}

interface Format {
  name: string;
  /** Header columns that identify this format (lower-case). */
  requires: string[];
  /** Returns null for rows that are not logins (secure notes, cards, and so on). */
  row(get: (column: string) => string): LoginRow | null;
}

const FORMATS: Format[] = [
  {
    name: 'Bitwarden',
    requires: ['type', 'name', 'login_uri', 'login_username', 'login_password'],
    row: (get) =>
      get('type') !== 'login'
        ? null
        : {
            name: get('name'),
            url: get('login_uri').split(',')[0]?.trim() ?? '',
            username: get('login_username'),
            password: get('login_password'),
            notes: get('notes'),
          },
  },
  {
    name: 'KeePassXC',
    requires: ['group', 'title', 'username', 'password', 'url'],
    row: (get) => ({ name: get('title'), url: get('url'), username: get('username'), password: get('password'), notes: get('notes') }),
  },
  {
    name: 'Firefox',
    requires: ['url', 'username', 'password', 'httprealm'],
    row: (get) => ({ name: '', url: get('url'), username: get('username'), password: get('password'), notes: '' }),
  },
  {
    name: 'Chrome or Edge',
    requires: ['name', 'url', 'username', 'password'],
    row: (get) => ({ name: get('name'), url: get('url'), username: get('username'), password: get('password'), notes: get('note') }),
  },
];

const clip = (s: string, max: number) => (s.length > max ? s.slice(0, max) : s);

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

function toCredential(row: LoginRow): CredentialInput {
  const url = row.url.trim();
  const validUrl = isHttpUrl(url);
  const notes = [row.notes.trim(), !validUrl && url ? `Original URL: ${url}` : ''].filter(Boolean).join('\n');
  const name = row.name.trim() || hostOf(url) || row.username.trim() || 'Imported login';
  return {
    type: 'website',
    name: clip(name, MAX_NAME_LENGTH),
    fields: {
      url: validUrl ? clip(url, MAX_FIELD_LENGTH) : '',
      username: clip(row.username, MAX_FIELD_LENGTH),
      password: clip(row.password, MAX_FIELD_LENGTH),
      notes: clip(notes, MAX_FIELD_LENGTH),
    },
  };
}

/** Returns null when the file is not a CSV export SecureVault recognizes. */
export function parseImport(text: string): ParsedImport | null {
  const rows = parseCsv(text);
  if (rows.length === 0) return null;
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const format = FORMATS.find((f) => f.requires.every((c) => header.includes(c)));
  if (!format) return null;

  const credentials: CredentialInput[] = [];
  let skipped = 0;
  for (const cells of rows.slice(1)) {
    const get = (column: string) => {
      const index = header.indexOf(column);
      return index >= 0 ? (cells[index] ?? '') : '';
    };
    const row = format.row(get);
    if (!row || row.password === '') {
      skipped++;
      continue;
    }
    credentials.push(toCredential(row));
  }
  return { format: format.name, credentials, skipped };
}
