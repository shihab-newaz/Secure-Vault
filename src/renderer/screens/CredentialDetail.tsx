import { useEffect, useState } from 'react';

import type { CredentialSummary } from '../../shared/api';
import { CREDENTIAL_SPECS, type FieldSpec } from '../../shared/credentials';
import { Dialog } from '../components/Dialog';
import { CopyIcon, EyeIcon, EyeOffIcon, KeyTag } from '../components/Icons';
import { useToast } from '../components/Toast';
import { api, errorMessage } from '../lib/api';
import { formatDate } from '../lib/format';

const REVEAL_SECONDS = 20;
const MASK = '••••••••••••';

function SecretValue({ credential, spec }: { credential: CredentialSummary; spec: FieldSpec }) {
  const toast = useToast();
  const [value, setValue] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(REVEAL_SECONDS);

  // Hide again after a short time. The parent remounts this per credential, so a
  // revealed value never carries over to another one.
  useEffect(() => {
    if (value === null) return;
    if (secondsLeft <= 0) {
      setValue(null);
      return;
    }
    const t = window.setTimeout(() => setSecondsLeft((s) => s - 1), 1000);
    return () => window.clearTimeout(t);
  }, [value, secondsLeft]);

  async function reveal() {
    try {
      setValue(await api.revealField(credential.id, spec.key));
      setSecondsLeft(REVEAL_SECONDS);
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  }

  async function copy() {
    try {
      await api.copyField(credential.id, spec.key);
      toast(`${spec.label} copied. The clipboard clears in 30 seconds.`);
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  }

  return (
    <div className="value-row">
      {value === null ? (
        <span className="mono masked" aria-label={`${spec.label} hidden`}>
          {MASK}
        </span>
      ) : (
        <span className="mono revealed">{value}</span>
      )}
      <span className="value-actions">
        {value === null ? (
          <button type="button" className="button button-small" onClick={reveal}>
            <EyeIcon /> Reveal
          </button>
        ) : (
          <button type="button" className="button button-small" onClick={() => setValue(null)}>
            <EyeOffIcon /> Hide <span className="countdown">{secondsLeft}s</span>
          </button>
        )}
        <button type="button" className="button button-small" onClick={copy}>
          <CopyIcon /> Copy
        </button>
      </span>
    </div>
  );
}

function PlainValue({ credential, spec, value }: { credential: CredentialSummary; spec: FieldSpec; value: string }) {
  const toast = useToast();
  async function copy() {
    try {
      await api.copyField(credential.id, spec.key);
      toast(`${spec.label} copied.`);
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  }
  if (spec.kind === 'multiline') return <p className="notes">{value}</p>;
  return (
    <div className="value-row">
      {spec.kind === 'url' ? (
        <a className="value-text" href={value} target="_blank" rel="noreferrer noopener">
          {value}
        </a>
      ) : (
        <span className="value-text">{value}</span>
      )}
      <span className="value-actions">
        <button type="button" className="button button-small" onClick={copy}>
          <CopyIcon /> Copy
        </button>
      </span>
    </div>
  );
}

export function CredentialDetail({
  credential,
  onEdit,
  onDeleted,
}: {
  credential: CredentialSummary;
  onEdit: () => void;
  onDeleted: () => void;
}) {
  const toast = useToast();
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const spec = CREDENTIAL_SPECS[credential.type];
  const rows = spec.fields.filter((f) => (f.secret ? credential.secretsSet.includes(f.key) : credential.fields[f.key]));

  async function remove() {
    try {
      await api.deleteCredential(credential.id);
      toast(`${credential.name} deleted.`);
      onDeleted();
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  }

  return (
    <article className="detail">
      <header className="detail-head">
        <KeyTag type={credential.type} size={30} />
        <div className="detail-title">
          <h1>{credential.name}</h1>
          <p className="muted">{spec.label}</p>
        </div>
        <div className="detail-actions">
          <button type="button" className="button" onClick={onEdit}>
            Edit
          </button>
          <button type="button" className="button button-quiet-danger" onClick={() => setConfirmingDelete(true)}>
            Delete
          </button>
        </div>
      </header>

      <dl className="fields">
        {rows.map((f) => (
          <div key={f.key} className="field-row">
            <dt>{f.label}</dt>
            <dd>
              {f.secret ? (
                <SecretValue credential={credential} spec={f} />
              ) : (
                <PlainValue credential={credential} spec={f} value={credential.fields[f.key]} />
              )}
            </dd>
          </div>
        ))}
      </dl>

      <p className="muted detail-dates">
        Added {formatDate(credential.createdAt)}
        {credential.updatedAt !== credential.createdAt && <>, last edited {formatDate(credential.updatedAt)}</>}
      </p>

      {confirmingDelete && (
        <Dialog title={`Delete ${credential.name}?`} onClose={() => setConfirmingDelete(false)}>
          <div className="stack">
            <p className="prose">This cannot be undone. Backups made earlier still contain it.</p>
            <div className="actions">
              <button type="button" className="button" autoFocus onClick={() => setConfirmingDelete(false)}>
                Cancel
              </button>
              <button type="button" className="button button-danger" onClick={remove}>
                Delete credential
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </article>
  );
}
