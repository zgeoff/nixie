import { ignoreRejection } from '@zgeoff/std';
import { use, useState } from 'react';
import type { ReactNode } from 'react';
import { useCallWhenOn } from '../call/call-context';
import { CallControls } from '../call/call-controls';
import { css } from '../styled-system/css';
import { ClientLockContext } from './client-lock-context';
import { LockNow } from './lock-now';

const cover = css({
  display: 'grid',
  minHeight: '100dvh',
  placeItems: 'center',
  padding: '6',
  backgroundColor: 'canvas',
  color: 'text',
});

const panel = css({
  display: 'grid',
  gap: '4',
  maxWidth: 'sm',
  '& button': {
    borderWidth: '1px',
    borderColor: 'borderStrong',
    borderRadius: 'md',
    padding: '2',
    cursor: 'pointer',
  },
});

interface ClientCoverProps {
  readonly children: ReactNode;
}

const titles = {
  locked: 'nixie is locked',
  recovery: 'No registered passkey remains',
  checking: 'Checking this browser…',
  offline: 'Waiting for a connection',
};

export function ClientCover(props: ClientCoverProps): ReactNode {
  const lock = use(ClientLockContext);
  const call = useCallWhenOn();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (!lock || lock.phase === 'open') {
    return props.children;
  }

  const run = async (action: () => Promise<void>, failure: string) => {
    setBusy(true);
    setError('');

    try {
      await action();
    } catch {
      setError(failure);

      lock.check();
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className={cover}>
      <div className={panel}>
        <h1 className={css({ fontSize: 'xl', fontWeight: 'semibold' })}>{titles[lock.phase]}</h1>
        {call?.snapshot.phase === 'live' ? <CallControls /> : null}
        {lock.phase === 'locked' && (
          <button
            type="button"
            name="unlock"
            disabled={busy}
            onClick={() => {
              ignoreRejection(
                run(() => lock.confirm(), 'The passkey check did not finish. Try again.'),
                'a failed check shows its message on the cover',
              );
            }}
          >
            Unlock with a passkey
          </button>
        )}
        {lock.phase === 'offline' && (
          <>
            <p>
              {lock.pending
                ? 'This browser is covered. Another offline tab may stay open until its own timer expires.'
                : 'Reconnect to check whether this browser is locked.'}
            </p>
            {!lock.pending && <LockNow />}
            <button type="button" onClick={lock.check}>
              Try again
            </button>
          </>
        )}
        {(lock.phase === 'locked' || lock.phase === 'recovery') && (
          <>
            <p>Lost your passkey? Sign out and enrol this browser again with a new code.</p>
            <button
              type="button"
              name="sign-out"
              disabled={busy}
              onClick={() => {
                ignoreRejection(
                  run(lock.signOut, 'Could not sign out. Try again.'),
                  'a failed sign-out shows its message on the cover',
                );
              }}
            >
              Sign out
            </button>
          </>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
    </main>
  );
}
