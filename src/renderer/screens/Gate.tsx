// The screens shown before the Vault is Unlocked: create, unlock, recover, restore.

import { useState, type FormEvent, type ReactNode } from 'react';

import { MIN_PASSWORD_LENGTH } from '../../shared/api';
import { Dialog } from '../components/Dialog';
import { KeyTag } from '../components/Icons';
import { api, errorMessage } from '../lib/api';

function GateLayout({ title, intro, children }: { title: string; intro: ReactNode; children: ReactNode }) {
  return (
    <main className="gate">
      <div className="gate-inner">
        <div className="gate-mark">
          <KeyTag size={56} />
          <span className="wordmark">SecureVault</span>
        </div>
        <h1>{title}</h1>
        <div className="prose gate-intro">{intro}</div>
        {children}
      </div>
    </main>
  );
}

function NewPasswordFields({
  password,
  confirm,
  onPassword,
  onConfirm,
  disabled,
  label = 'Master password',
}: {
  password: string;
  confirm: string;
  onPassword: (v: string) => void;
  onConfirm: (v: string) => void;
  disabled: boolean;
  label?: string;
}) {
  const length = [...password].length;
  return (
    <>
      <label className="field">
        <span>{label}</span>
        <input
          type="password"
          autoFocus
          required
          autoComplete="new-password"
          value={password}
          onChange={(e) => onPassword(e.target.value)}
          disabled={disabled}
          aria-describedby="password-hint"
        />
        <small id="password-hint" className={length > 0 && length < MIN_PASSWORD_LENGTH ? 'hint hint-warn' : 'hint'}>
          {length >= MIN_PASSWORD_LENGTH
            ? 'Long enough. A phrase of several unrelated words is easier to remember than symbols.'
            : `At least ${MIN_PASSWORD_LENGTH} characters${length > 0 ? `, ${MIN_PASSWORD_LENGTH - length} to go` : ''}.`}
        </small>
      </label>
      <label className="field">
        <span>Type it again</span>
        <input
          type="password"
          required
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => onConfirm(e.target.value)}
          disabled={disabled}
        />
      </label>
    </>
  );
}

function checkNewPassword(password: string, confirm: string): string | null {
  if ([...password].length < MIN_PASSWORD_LENGTH) return `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  if (password !== confirm) return 'The two passwords do not match.';
  return null;
}

export function CreateVault({ onCreated, onRestored }: { onCreated: (codes: string[]) => void; onRestored: () => void }) {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [restoring, setRestoring] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const problem = checkNewPassword(password, confirm);
    if (problem) return setError(problem);
    setBusy(true);
    setError(null);
    try {
      const { recoveryCodes } = await api.create(password);
      onCreated(recoveryCodes);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <GateLayout
      title="Create your vault"
      intro={
        <p>
          Your credentials stay on this computer, encrypted with your master password. There is no account and no server, so nobody
          can reset the password for you. You will get recovery codes for that.
        </p>
      }
    >
      <form className="stack" onSubmit={submit}>
        <NewPasswordFields password={password} confirm={confirm} onPassword={setPassword} onConfirm={setConfirm} disabled={busy} />
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="button button-primary button-block" disabled={busy}>
          {busy ? 'Creating vault…' : 'Create vault'}
        </button>
      </form>
      <p className="gate-alt">
        Moving from another computer?{' '}
        <button type="button" className="link" onClick={() => setRestoring(true)}>
          Restore from a backup
        </button>
      </p>
      {restoring && <RestoreDialog onClose={() => setRestoring(false)} onRestored={onRestored} currentPasswordNeeded={false} />}
    </GateLayout>
  );
}

export function UnlockVault({ onUnlocked, lockMessage }: { onUnlocked: () => void; lockMessage: string | null }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [recovering, setRecovering] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.unlock(password);
      setPassword('');
      onUnlocked();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  if (recovering) return <RecoverVault onRecovered={onUnlocked} onCancel={() => setRecovering(false)} />;

  return (
    <GateLayout title="Unlock your vault" intro={lockMessage ? <p>{lockMessage}</p> : null}>
      <form className="stack" onSubmit={submit}>
        <label className="field">
          <span>Master password</span>
          <input
            type="password"
            autoFocus
            required
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={busy}
          />
        </label>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="button button-primary button-block" disabled={busy || !password}>
          {busy ? 'Unlocking…' : 'Unlock'}
        </button>
      </form>
      <p className="gate-alt">
        Forgot your master password?{' '}
        <button type="button" className="link" onClick={() => setRecovering(true)}>
          Use a recovery code
        </button>
      </p>
    </GateLayout>
  );
}

function RecoverVault({ onRecovered, onCancel }: { onRecovered: () => void; onCancel: () => void }) {
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const problem = checkNewPassword(password, confirm);
    if (problem) return setError(problem);
    setBusy(true);
    setError(null);
    try {
      await api.recover(code, password);
      onRecovered();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <GateLayout
      title="Use a recovery code"
      intro={<p>Enter one of the codes you saved when you created the vault, then choose a new master password. Each code works once.</p>}
    >
      <form className="stack" onSubmit={submit}>
        <label className="field">
          <span>Recovery code</span>
          <input
            className="mono"
            required
            autoFocus
            spellCheck={false}
            autoCapitalize="characters"
            placeholder="XXXX-XXXX-XXXX-XXXX"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            disabled={busy}
          />
        </label>
        <NewPasswordFields
          label="New master password"
          password={password}
          confirm={confirm}
          onPassword={setPassword}
          onConfirm={setConfirm}
          disabled={busy}
        />
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="actions">
          <button type="button" className="button" onClick={onCancel} disabled={busy}>
            Back
          </button>
          <button type="submit" className="button button-primary" disabled={busy}>
            {busy ? 'Unlocking…' : 'Unlock and set password'}
          </button>
        </div>
      </form>
    </GateLayout>
  );
}

export function RestoreDialog({
  onClose,
  onRestored,
  currentPasswordNeeded,
}: {
  onClose: () => void;
  onRestored: () => void;
  currentPasswordNeeded: boolean;
}) {
  const [backupPassword, setBackupPassword] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const restored = await api.restore(backupPassword, currentPasswordNeeded ? currentPassword : null);
      if (restored) onRestored();
      else setBusy(false);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <Dialog title="Restore from a backup" onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <div className="prose">
          {currentPasswordNeeded ? (
            <p>
              The backup <strong>replaces everything in this vault</strong>. Credentials added since the backup was made will be lost.
            </p>
          ) : (
            <p>Choose a SecureVault backup file next. It opens with the master password it had when it was saved.</p>
          )}
        </div>
        <label className="field">
          <span>Master password of the backup</span>
          <input type="password" autoFocus required value={backupPassword} onChange={(e) => setBackupPassword(e.target.value)} disabled={busy} />
        </label>
        {currentPasswordNeeded && (
          <label className="field">
            <span>Master password of this vault</span>
            <input type="password" required value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} disabled={busy} />
          </label>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="actions">
          <button type="button" className="button" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" className={currentPasswordNeeded ? 'button button-danger' : 'button button-primary'} disabled={busy}>
            {busy ? 'Restoring…' : 'Choose backup file'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

/** Shows Recovery Codes once, and only moves on after the owner confirms they saved them. */
export function RecoveryCodes({ codes, onDone, replacing }: { codes: string[]; onDone: () => void; replacing?: boolean }) {
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function saveFile() {
    try {
      if (await api.saveRecoveryCodes(codes)) setSaved(true);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <GateLayout
      title="Save your recovery codes"
      intro={
        <p>
          If you forget your master password, each code unlocks the vault once. {replacing ? 'Your old codes no longer work. ' : ''}
          SecureVault will not show these again. Print them or keep the file somewhere offline, not next to the vault.
        </p>
      }
    >
      <ol className="codes">
        {codes.map((code) => (
          <li key={code} className="mono">
            {code}
          </li>
        ))}
      </ol>
      <div className="stack">
        <button type="button" className="button button-block" onClick={saveFile}>
          Save as a text file
        </button>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <label className="check">
          <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />
          <span>I have saved these codes somewhere safe</span>
        </label>
        <button type="button" className="button button-primary button-block" disabled={!saved} onClick={onDone}>
          Continue to vault
        </button>
      </div>
    </GateLayout>
  );
}
