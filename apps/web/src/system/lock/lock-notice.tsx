import { Pressable } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { useEffect, useSyncExternalStore } from 'react';
import { PageNotice } from '../shell/page-notice.tsx';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { useBrowserLock } from './use-browser-lock.ts';

// Says why the last lock you pressed did not hold. With no passkey to open it again, nixie locks
// nothing, so the page that adds one opens, and the lock goes out after it.
export function LockNotice(): ReactNode {
  const nixie = useNixieClient();
  const lock = useBrowserLock();
  const state = useSyncExternalStore(lock.subscribe, lock.readState);
  const refusal = state.kind === 'open' ? state.refusal : null;
  const needsPasskey = refusal?.kind === 'no-passkey';

  useEffect(() => {
    if (!needsPasskey) {
      return;
    }

    const addThenLock = async (): Promise<void> => {
      lock.dismissRefusal();

      if ((await nixie.passkeys.request()) === 'added') {
        lock.press();
      }
    };

    void addThenLock();
  }, [lock, needsPasskey, nixie]);

  return refusal?.kind === 'other' ? (
    <PageNotice
      action={<Pressable kind="plain" label="Close" onClick={lock.dismissRefusal} size="small" />}
      tone="pink"
    >
      <p role="alert">This browser did not lock. {refusal.reason}</p>
    </PageNotice>
  ) : null;
}
