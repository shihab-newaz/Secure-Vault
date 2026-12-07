import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { CredentialSummary } from '../../shared/api';
import { CREDENTIAL_SPECS, CREDENTIAL_TYPES, type CredentialType } from '../../shared/credentials';
import { ActivityIcon, KeyTag, LockIcon, PlusIcon, SearchIcon, SettingsIcon } from '../components/Icons';
import { useToast } from '../components/Toast';
import { api, errorMessage, shortcut } from '../lib/api';
import { Activity } from './Activity';
import { CredentialDetail } from './CredentialDetail';
import { CredentialEditor } from './CredentialEditor';
import { Settings } from './Settings';

type View =
  | { kind: 'credential'; id: string }
  | { kind: 'new' }
  | { kind: 'edit'; id: string }
  | { kind: 'activity' }
  | { kind: 'settings' }
  | { kind: 'empty' };

/** The line under a Credential's name in the list. */
function subtitle(c: CredentialSummary): string {
  const f = c.fields;
  switch (c.type) {
    case 'website':
      return f.username ?? hostOf(f.url) ?? '';
    case 'api':
      return f.provider ?? hostOf(f.endpoint) ?? '';
    case 'database':
      return [f.engine, f.host].filter(Boolean).join(' on ');
    default:
      return f.username ?? '';
  }
}

function hostOf(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    return new URL(url).hostname;
  } catch {
    return undefined;
  }
}

function matches(c: CredentialSummary, query: string): boolean {
  if (!query) return true;
  const q = query.toLowerCase();
  return c.name.toLowerCase().includes(q) || Object.values(c.fields).some((v) => v.toLowerCase().includes(q));
}

export function VaultView({
  onLock,
  onCodesReplaced,
  onRestored,
  onDeleted,
}: {
  onLock: () => void;
  onCodesReplaced: (codes: string[]) => void;
  onRestored: () => void;
  onDeleted: () => void;
}) {
  const toast = useToast();
  const [credentials, setCredentials] = useState<CredentialSummary[] | null>(null);
  const [view, setView] = useState<View>({ kind: 'empty' });
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<CredentialType | 'all'>('all');
  const searchRef = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    try {
      setCredentials(await api.listCredentials());
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  }, [toast]);
  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Ctrl/Cmd+F searches, Ctrl/Cmd+N adds.
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      if (event.key === 'f') {
        event.preventDefault();
        searchRef.current?.focus();
      } else if (event.key === 'n') {
        event.preventDefault();
        setView({ kind: 'new' });
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const visible = useMemo(
    () => (credentials ?? []).filter((c) => (filter === 'all' || c.type === filter) && matches(c, query.trim())),
    [credentials, filter, query],
  );
  const counts = useMemo(() => {
    const n: Partial<Record<CredentialType, number>> = {};
    for (const c of credentials ?? []) n[c.type] = (n[c.type] ?? 0) + 1;
    return n;
  }, [credentials]);

  const selectedId = view.kind === 'credential' || view.kind === 'edit' ? view.id : null;
  const selected = credentials?.find((c) => c.id === selectedId) ?? null;

  async function lock() {
    try {
      await api.lock();
    } finally {
      onLock();
    }
  }

  function renderPane() {
    if (credentials === null) return null;
    switch (view.kind) {
      case 'new':
        return (
          <CredentialEditor
            existing={null}
            onCancel={() => setView({ kind: 'empty' })}
            onSaved={(saved) => {
              void refresh();
              setView({ kind: 'credential', id: saved.id });
            }}
          />
        );
      case 'edit':
        return selected ? (
          <CredentialEditor
            key={selected.id}
            existing={selected}
            onCancel={() => setView({ kind: 'credential', id: selected.id })}
            onSaved={(saved) => {
              void refresh();
              setView({ kind: 'credential', id: saved.id });
            }}
          />
        ) : null;
      case 'credential':
        return selected ? (
          <CredentialDetail
            key={selected.id}
            credential={selected}
            onEdit={() => setView({ kind: 'edit', id: selected.id })}
            onDeleted={() => {
              void refresh();
              setView({ kind: 'empty' });
            }}
          />
        ) : null;
      case 'activity':
        return <Activity credentials={credentials} onOpen={(id) => setView({ kind: 'credential', id })} />;
      case 'settings':
        return (
          <Settings
            onCodesReplaced={onCodesReplaced}
            onRestored={() => {
              void refresh();
              setView({ kind: 'empty' });
              onRestored();
            }}
            onImported={() => void refresh()}
            onDeleted={onDeleted}
          />
        );
      case 'empty':
        return credentials.length === 0 ? (
          <div className="empty">
            <h1>Your vault is empty</h1>
            <p className="prose">
              Add a website login, an API key or a database password. You can also bring in everything from your browser or another
              password manager.
            </p>
            <div className="actions actions-start">
              <button type="button" className="button button-primary" onClick={() => setView({ kind: 'new' })}>
                Add a credential
              </button>
              <button type="button" className="button" onClick={() => setView({ kind: 'settings' })}>
                Import from a CSV file
              </button>
            </div>
          </div>
        ) : (
          <div className="empty">
            <p className="muted">
              Choose a credential, or press {shortcut('N')} to add one and {shortcut('F')} to search.
            </p>
          </div>
        );
    }
  }

  return (
    <div className="shell">
      <aside className="sidebar">
        <header className="sidebar-head">
          <KeyTag size={22} />
          <span className="wordmark">SecureVault</span>
          <button type="button" className="button button-small lock-button" onClick={lock} title={`Lock (${shortcut('L')})`}>
            <LockIcon /> Lock
          </button>
        </header>

        <div className="search">
          <SearchIcon />
          <input
            ref={searchRef}
            type="search"
            placeholder="Search"
            aria-label="Search credentials"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>

        <div className="filters" role="radiogroup" aria-label="Show">
          {(['all', ...CREDENTIAL_TYPES] as const).map((t) => {
            const count = t === 'all' ? (credentials?.length ?? 0) : (counts[t] ?? 0);
            if (t !== 'all' && count === 0) return null;
            return (
              <label key={t} className={filter === t ? 'filter filter-on' : 'filter'}>
                <input type="radio" name="filter" checked={filter === t} onChange={() => setFilter(t)} />
                {t === 'all' ? 'All' : CREDENTIAL_SPECS[t].plural}
                <span className="count">{count}</span>
              </label>
            );
          })}
        </div>

        <ul className="cred-list" aria-label="Credentials">
          {visible.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                className={c.id === selectedId ? 'cred cred-on' : 'cred'}
                aria-current={c.id === selectedId ? 'true' : undefined}
                onClick={() => setView({ kind: 'credential', id: c.id })}
              >
                <KeyTag type={c.type} size={18} />
                <span className="cred-text">
                  <span className="cred-name">{c.name}</span>
                  <span className="cred-sub">{subtitle(c)}</span>
                </span>
              </button>
            </li>
          ))}
          {credentials !== null && visible.length === 0 && credentials.length > 0 && <li className="muted cred-none">No matches.</li>}
        </ul>

        <nav className="sidebar-foot" aria-label="Vault">
          <button type="button" className="button button-primary" onClick={() => setView({ kind: 'new' })}>
            <PlusIcon /> New
          </button>
          <button
            type="button"
            className={view.kind === 'activity' ? 'nav nav-on' : 'nav'}
            aria-current={view.kind === 'activity' ? 'page' : undefined}
            onClick={() => setView({ kind: 'activity' })}
          >
            <ActivityIcon /> Activity
          </button>
          <button
            type="button"
            className={view.kind === 'settings' ? 'nav nav-on' : 'nav'}
            aria-current={view.kind === 'settings' ? 'page' : undefined}
            onClick={() => setView({ kind: 'settings' })}
          >
            <SettingsIcon /> Settings
          </button>
        </nav>
      </aside>

      <main className="pane">{renderPane()}</main>
    </div>
  );
}
