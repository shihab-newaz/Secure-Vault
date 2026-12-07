import { useCallback, useEffect, useState } from 'react';

import type { ActivityEntry, CredentialSummary } from '../../shared/api';
import { useToast } from '../components/Toast';
import { api, errorMessage } from '../lib/api';
import { describeActivity, formatDateTime, isWarning } from '../lib/format';

const PAGE = 100;

export function Activity({ credentials, onOpen }: { credentials: CredentialSummary[]; onOpen: (id: string) => void }) {
  const toast = useToast();
  const [entries, setEntries] = useState<ActivityEntry[]>([]);
  const [done, setDone] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(
    async (offset: number) => {
      setLoading(true);
      try {
        const page = await api.listActivity(PAGE, offset);
        setEntries((prev) => (offset === 0 ? page : [...prev, ...page]));
        setDone(page.length < PAGE);
      } catch (err) {
        toast(errorMessage(err), 'error');
      } finally {
        setLoading(false);
      }
    },
    [toast],
  );
  useEffect(() => {
    void load(0);
  }, [load]);

  const typeOf = (id: string | null) => credentials.find((c) => c.id === id)?.type ?? null;

  return (
    <section className="page">
      <header className="page-head">
        <h1>Activity</h1>
        <p className="muted">Everything that happened in this vault, newest first. It never records secret values.</p>
      </header>
      {entries.length === 0 && !loading ? (
        <p className="muted">Nothing yet.</p>
      ) : (
        <table className="activity">
          <thead>
            <tr>
              <th scope="col">When</th>
              <th scope="col">What happened</th>
              <th scope="col">Credential</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((entry) => (
              <tr key={entry.id} className={isWarning(entry) ? 'warning' : undefined}>
                <td className="when">{formatDateTime(entry.at)}</td>
                <td>{describeActivity(entry, typeOf(entry.credentialId))}</td>
                <td>
                  {entry.credentialId === null ? null : entry.credentialName === null ? (
                    <span className="muted">Deleted credential</span>
                  ) : (
                    <button type="button" className="link" onClick={() => onOpen(entry.credentialId!)}>
                      {entry.credentialName}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {!done && entries.length > 0 && (
        <button type="button" className="button" onClick={() => load(entries.length)} disabled={loading}>
          {loading ? 'Loading…' : 'Show older activity'}
        </button>
      )}
    </section>
  );
}
