import { useState, type FormEvent } from 'react';

import type { CredentialSummary } from '../../shared/api';
import { CREDENTIAL_SPECS, CREDENTIAL_TYPES, MAX_NAME_LENGTH, type CredentialType, type FieldSpec } from '../../shared/credentials';
import { DiceIcon, EyeIcon, EyeOffIcon, KeyTag } from '../components/Icons';
import { useToast } from '../components/Toast';
import { api, errorMessage } from '../lib/api';
import { Generator } from './Generator';

function SecretInput({
  spec,
  value,
  onChange,
  editing,
  alreadySet,
}: {
  spec: FieldSpec;
  value: string;
  onChange: (v: string) => void;
  editing: boolean;
  alreadySet: boolean;
}) {
  const [visible, setVisible] = useState(false);
  const [generating, setGenerating] = useState(false);
  const id = `field-${spec.key}`;
  return (
    <div className="field">
      <label htmlFor={id}>{spec.label}</label>
      <div className="input-with-actions">
        <input
          id={id}
          className="mono"
          type={visible ? 'text' : 'password'}
          autoComplete="off"
          spellCheck={false}
          value={value}
          placeholder={editing && alreadySet ? 'Leave empty to keep the current value' : ''}
          onChange={(e) => onChange(e.target.value)}
        />
        <button
          type="button"
          className="icon-button"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? `Hide ${spec.label}` : `Show ${spec.label}`}
          aria-pressed={visible}
        >
          {visible ? <EyeOffIcon /> : <EyeIcon />}
        </button>
        <button
          type="button"
          className="icon-button"
          onClick={() => setGenerating((g) => !g)}
          aria-label={`Generate ${spec.label}`}
          aria-expanded={generating}
        >
          <DiceIcon />
        </button>
      </div>
      {generating && (
        <Generator
          onClose={() => setGenerating(false)}
          onUse={(generated) => {
            onChange(generated);
            setVisible(true);
            setGenerating(false);
          }}
        />
      )}
    </div>
  );
}

function PlainInput({ spec, value, onChange }: { spec: FieldSpec; value: string; onChange: (v: string) => void }) {
  const id = `field-${spec.key}`;
  return (
    <div className="field">
      <label htmlFor={id}>{spec.label}</label>
      {spec.kind === 'multiline' ? (
        <textarea id={id} rows={4} value={value} onChange={(e) => onChange(e.target.value)} />
      ) : spec.kind === 'select' ? (
        <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">Not set</option>
          {spec.options?.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      ) : (
        <input
          id={id}
          type={spec.kind === 'url' ? 'url' : 'text'}
          spellCheck={false}
          autoComplete="off"
          placeholder={spec.placeholder}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </div>
  );
}

/** Adds a Credential, or edits one when `existing` is given. */
export function CredentialEditor({
  existing,
  onSaved,
  onCancel,
}: {
  existing: CredentialSummary | null;
  onSaved: (saved: CredentialSummary) => void;
  onCancel: () => void;
}) {
  const toast = useToast();
  const [type, setType] = useState<CredentialType>(existing?.type ?? 'website');
  const [name, setName] = useState(existing?.name ?? '');
  const [fields, setFields] = useState<Record<string, string>>(existing ? { ...existing.fields } : {});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const spec = CREDENTIAL_SPECS[type];

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const input = { type, name, fields: Object.fromEntries(spec.fields.map((f) => [f.key, fields[f.key] ?? ''])) };
    try {
      const saved = existing ? await api.updateCredential(existing.id, input) : await api.createCredential(input);
      toast(existing ? `${saved.name} saved.` : `${saved.name} added.`);
      onSaved(saved);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <form className="editor" onSubmit={submit}>
      <header className="detail-head">
        <KeyTag type={type} size={30} />
        <div className="detail-title">
          <h1>{existing ? `Edit ${existing.name}` : 'New credential'}</h1>
        </div>
      </header>

      {!existing && (
        <fieldset className="type-picker">
          <legend>Kind</legend>
          {CREDENTIAL_TYPES.map((t) => (
            <label key={t} className={t === type ? 'type-option type-option-on' : 'type-option'}>
              <input
                type="radio"
                name="credential-type"
                value={t}
                checked={t === type}
                onChange={() => {
                  setType(t);
                  setFields({});
                }}
              />
              <KeyTag type={t} size={16} />
              {CREDENTIAL_SPECS[t].label}
            </label>
          ))}
        </fieldset>
      )}

      <div className="field">
        <label htmlFor="credential-name">Name</label>
        <input
          id="credential-name"
          required
          autoFocus
          maxLength={MAX_NAME_LENGTH}
          value={name}
          placeholder={type === 'website' ? 'GitHub' : type === 'api' ? 'Stripe live keys' : type === 'database' ? 'Production Postgres' : ''}
          onChange={(e) => setName(e.target.value)}
        />
      </div>

      {spec.fields.map((f) =>
        f.secret ? (
          <SecretInput
            key={`${type}-${f.key}`}
            spec={f}
            value={fields[f.key] ?? ''}
            onChange={(v) => setFields((prev) => ({ ...prev, [f.key]: v }))}
            editing={!!existing}
            alreadySet={!!existing?.secretsSet.includes(f.key)}
          />
        ) : (
          <PlainInput key={`${type}-${f.key}`} spec={f} value={fields[f.key] ?? ''} onChange={(v) => setFields((prev) => ({ ...prev, [f.key]: v }))} />
        ),
      )}

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="actions actions-start">
        <button type="submit" className="button button-primary" disabled={busy}>
          {busy ? 'Saving…' : existing ? 'Save changes' : 'Add credential'}
        </button>
        <button type="button" className="button" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
      </div>
    </form>
  );
}
