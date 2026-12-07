import { useCallback, useEffect, useState } from 'react';

import type { LockReason, VaultState } from '../shared/api';
import { ToastProvider } from './components/Toast';
import { api, onLocked } from './lib/api';
import { CreateVault, RecoveryCodes, UnlockVault } from './screens/Gate';
import { VaultView } from './screens/VaultView';

const LOCK_MESSAGES: Partial<Record<LockReason, string>> = {
  idle: 'Locked after 5 minutes without input.',
  'screen-locked': 'Locked because the screen locked.',
  suspend: 'Locked because the computer went to sleep.',
};

function Root() {
  const [state, setState] = useState<VaultState | 'loading'>('loading');
  const [codes, setCodes] = useState<{ list: string[]; replacing: boolean } | null>(null);
  const [lockMessage, setLockMessage] = useState<string | null>(null);
  // Bumped to remount the vault view after a restore, so no stale data is shown.
  const [generation, setGeneration] = useState(0);

  const refresh = useCallback(async () => {
    setState(await api.getState());
  }, []);

  useEffect(() => {
    void refresh();
    return onLocked((reason) => {
      setCodes(null);
      setLockMessage(LOCK_MESSAGES[reason] ?? null);
      void refresh();
    });
  }, [refresh]);

  if (state === 'loading') return null;

  if (codes) {
    return (
      <RecoveryCodes
        codes={codes.list}
        replacing={codes.replacing}
        onDone={() => {
          setCodes(null);
          void refresh();
        }}
      />
    );
  }

  switch (state) {
    case 'uninitialized':
      return (
        <CreateVault
          onCreated={(list) => setCodes({ list, replacing: false })}
          onRestored={() => {
            setGeneration((g) => g + 1);
            void refresh();
          }}
        />
      );
    case 'locked':
      return (
        <UnlockVault
          lockMessage={lockMessage}
          onUnlocked={() => {
            setLockMessage(null);
            void refresh();
          }}
        />
      );
    case 'unlocked':
      return (
        <VaultView
          key={generation}
          onLock={() => void refresh()}
          onCodesReplaced={(list) => setCodes({ list, replacing: true })}
          onRestored={() => setGeneration((g) => g + 1)}
          onDeleted={() => void refresh()}
        />
      );
  }
}

export function App() {
  return (
    <ToastProvider>
      <Root />
    </ToastProvider>
  );
}
