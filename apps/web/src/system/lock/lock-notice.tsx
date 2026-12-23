import type { ReactNode } from 'react';
import { useEffect, useSyncExternalStore } from 'react';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { useBrowserLock } from './use-browser-lock.ts';

export interface LockNoticeProps {
  readonly className: string;
}

// Says why the last lock you pressed did not hold. With no passkey to open it again, nixie locks
// nothing, so the page that adds one opens, and the lock goes out after it.
export function LockNotice(props: LockNoticeProps): ReactNode {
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
    <p className={props.className} role="alert">
      This browser did not lock. {refusal.reason}{' '}
      <button onClick={lock.dismissRefusal} type="button">
        Close
      </button>
    </p>
  ) : null;
}
