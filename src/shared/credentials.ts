// What each Credential Type holds. Shared by the main process, which enforces it,
// and the UI, which renders forms from it.

export const CREDENTIAL_TYPES = ['website', 'application', 'api', 'database', 'generic'] as const;
export type CredentialType = (typeof CREDENTIAL_TYPES)[number];

export type FieldKind = 'text' | 'url' | 'multiline' | 'select';

export interface FieldSpec {
  key: string;
  label: string;
  /** Secret Fields stay hidden until the owner reveals or copies them. */
  secret: boolean;
  kind: FieldKind;
  options?: readonly string[];
  placeholder?: string;
}

export interface CredentialTypeSpec {
  label: string;
  plural: string;
  fields: readonly FieldSpec[];
}

export const DATABASE_ENGINES = [
  'PostgreSQL',
  'MySQL',
  'MariaDB',
  'SQLite',
  'Microsoft SQL Server',
  'Oracle',
  'MongoDB',
  'Redis',
  'Other',
] as const;

const notes: FieldSpec = { key: 'notes', label: 'Notes', secret: false, kind: 'multiline' };

export const CREDENTIAL_SPECS: Record<CredentialType, CredentialTypeSpec> = {
  website: {
    label: 'Website',
    plural: 'Websites',
    fields: [
      { key: 'url', label: 'URL', secret: false, kind: 'url', placeholder: 'https://example.com' },
      { key: 'username', label: 'Username', secret: false, kind: 'text' },
      { key: 'password', label: 'Password', secret: true, kind: 'text' },
      notes,
    ],
  },
  application: {
    label: 'Application',
    plural: 'Applications',
    fields: [
      { key: 'username', label: 'Username', secret: false, kind: 'text' },
      { key: 'password', label: 'Password', secret: true, kind: 'text' },
      { key: 'license_key', label: 'License key', secret: true, kind: 'text' },
      notes,
    ],
  },
  api: {
    label: 'API key',
    plural: 'API keys',
    fields: [
      { key: 'provider', label: 'Provider', secret: false, kind: 'text', placeholder: 'Stripe, OpenAI, AWS' },
      { key: 'endpoint', label: 'Endpoint', secret: false, kind: 'url', placeholder: 'https://api.example.com' },
      { key: 'api_key', label: 'Key', secret: true, kind: 'text' },
      { key: 'api_secret', label: 'Secret', secret: true, kind: 'text' },
      notes,
    ],
  },
  database: {
    label: 'Database',
    plural: 'Databases',
    fields: [
      { key: 'engine', label: 'Engine', secret: false, kind: 'select', options: DATABASE_ENGINES },
      { key: 'host', label: 'Host', secret: false, kind: 'text', placeholder: 'db.internal:5432' },
      { key: 'database_name', label: 'Database', secret: false, kind: 'text' },
      { key: 'username', label: 'Username', secret: false, kind: 'text' },
      { key: 'password', label: 'Password', secret: true, kind: 'text' },
      notes,
    ],
  },
  generic: {
    label: 'Other secret',
    plural: 'Other secrets',
    fields: [
      { key: 'username', label: 'Identifier', secret: false, kind: 'text' },
      { key: 'secret', label: 'Secret', secret: true, kind: 'text' },
      notes,
    ],
  },
};

export const MAX_NAME_LENGTH = 200;
export const MAX_FIELD_LENGTH = 10_000;

export function isCredentialType(value: unknown): value is CredentialType {
  return typeof value === 'string' && (CREDENTIAL_TYPES as readonly string[]).includes(value);
}

export function fieldSpec(type: CredentialType, key: string): FieldSpec | undefined {
  return CREDENTIAL_SPECS[type].fields.find((f) => f.key === key);
}

export function secretKeys(type: CredentialType): string[] {
  return CREDENTIAL_SPECS[type].fields.filter((f) => f.secret).map((f) => f.key);
}

export function isHttpUrl(value: string): boolean {
  try {
    const u = new URL(value);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}
