import { useEffect, useState, type FormEvent, type ReactNode } from 'react';

import { MIN_PASSWORD_LENGTH } from '../../shared/api';
import { PasswordPrompt } from '../components/Dialog';
import { useToast } from '../components/Toast';
import { api, errorMessage } from '../lib/api';
import { RestoreDialog } from './Gate';

function Section({ title, children, danger }: { title: string; children: ReactNode; danger?: boolean }) {
  return (
    <section className={danger ? 'setting setting-danger' : 'setting'}>
      <h2>{title}</h2>
      {children}
    </section>
  );
}

function ChangePassword() {
  const toast = useToast();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if ([...next].length < MIN_PASSWORD_LENGTH) return setError(`Use at least ${MIN_PASSWORD_LENGTH} characters.`);
    if (next !== confirm) return setError('The two new passwords do not match.');
    setBusy(true);
    setError(null);
    try {
      await api.changePassword(current, next);
      setCurrent('');
      setNext('');
      setConfirm('');
      toast('Master password changed. Backups made before now still open with the old one.');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="stack narrow" onSubmit={submit}>
      <label className="field">
        <span>Current master password</span>
        <input type="password" required autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} disabled={busy} />
      </label>
      <label className="field">
        <span>New master password</span>
        <input type="password" required autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} disabled={busy} />
      </label>
      <label className="field">
        <span>Type the new one again</span>
        <input type="password" required autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} disabled={busy} />
      </label>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="actions actions-start">
        <button type="submit" className="button button-primary" disabled={busy}>
          {busy ? 'Changing…' : 'Change master password'}
        </button>
      </div>
    </form>
  );
}

type Prompt = 'codes' | 'backup' | 'delete' | 'restore' | null;

export function Settings({
  onCodesReplaced,
  onRestored,
  onImported,
  onDeleted,
}: {
  onCodesReplaced: (codes: string[]) => void;
  onRestored: () => void;
  onImported: () => void;
  onDeleted: () => void;
}) {
  const toast = useToast();
  const [prompt, setPrompt] = useState<Prompt>(null);
  const [codesLeft, setCodesLeft] = useState<number | null>(null);
  const [importing, setImporting] = useState(false);

  useEffect(() => {
    api.recoveryCodesRemaining().then(setCodesLeft, () => setCodesLeft(null));
  }, []);

  async function importFile() {
    setImporting(true);
    try {
      const result = await api.importFile();
      if (result) {
        const skipped = result.skipped ? ` ${result.skipped} without a password were skipped.` : '';
        toast(`Imported ${result.imported} from ${result.format}.${skipped} Delete the CSV file now: it holds your passwords in plain text.`);
        onImported();
      }
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setImporting(false);
    }
  }

  return (
    <section className="page">
      <header className="page-head">
        <h1>Settings</h1>
      </header>

      <Section title="Master password">
        <p className="prose">It encrypts the vault. SecureVault cannot recover it for you; only a recovery code can.</p>
        <ChangePassword />
      </Section>

      <Section title="Recovery codes">
        <p className="prose">
          {codesLeft === null ? 'Recovery codes unlock the vault if you forget your master password.' : `${codesLeft} of 8 recovery codes left.`}{' '}
          Replacing them makes every old code stop working.
        </p>
        <button type="button" className="button" onClick={() => setPrompt('codes')}>
          Replace recovery codes
        </button>
      </Section>

      <Section title="Backup">
        <p className="prose">
          Save an encrypted copy of the vault. It opens on any computer with the master password you have when you save it, so it is
          also how you move to a new computer.
        </p>
        <div className="actions actions-start">
          <button type="button" className="button" onClick={() => setPrompt('backup')}>
            Back up vault
          </button>
          <button type="button" className="button" onClick={() => setPrompt('restore')}>
            Restore from a backup
          </button>
        </div>
      </Section>

      <Section title="Import">
        <p className="prose">Bring in passwords exported as CSV from Chrome, Edge, Firefox, Bitwarden or KeePassXC.</p>
        <button type="button" className="button" onClick={importFile} disabled={importing}>
          {importing ? 'Importing…' : 'Import CSV file'}
        </button>
      </Section>

      <Section title="Locking">
        <p className="prose">
          The vault locks after 5 minutes without keyboard or mouse input, when your screen locks, when the computer sleeps and when you
          close the window.
        </p>
      </Section>

      <Section title="Delete vault" danger>
        <p className="prose">Permanently delete every credential on this computer. Backups you saved are not affected.</p>
        <button type="button" className="button button-quiet-danger" onClick={() => setPrompt('delete')}>
          Delete vault
        </button>
      </Section>

      {prompt === 'codes' && (
        <PasswordPrompt
          title="Replace recovery codes"
          description={<p>You will get 8 new codes. The old ones stop working right away.</p>}
          confirmLabel="Replace codes"
          onClose={() => setPrompt(null)}
          onConfirm={async (password) => {
            const { recoveryCodes } = await api.regenerateRecoveryCodes(password);
            setPrompt(null);
            onCodesReplaced(recoveryCodes);
          }}
        />
      )}
      {prompt === 'backup' && (
        <PasswordPrompt
          title="Back up vault"
          description={<p>Choose where to save the backup next. Keep it somewhere other than this computer.</p>}
          confirmLabel="Choose location"
          onClose={() => setPrompt(null)}
          onConfirm={async (password) => {
            const saved = await api.backup(password);
            setPrompt(null);
            if (saved) toast('Backup saved.');
          }}
        />
      )}
      {prompt === 'delete' && (
        <PasswordPrompt
          title="Delete vault"
          danger
          description={<p>Every credential on this computer will be deleted. This cannot be undone.</p>}
          confirmLabel="Delete vault"
          onClose={() => setPrompt(null)}
          onConfirm={async (password) => {
            await api.deleteVault(password);
            onDeleted();
          }}
        />
      )}
      {prompt === 'restore' && (
        <RestoreDialog
          currentPasswordNeeded
          onClose={() => setPrompt(null)}
          onRestored={() => {
            setPrompt(null);
            toast('Vault restored from the backup.');
            onRestored();
          }}
        />
      )}
    </section>
  );
}
