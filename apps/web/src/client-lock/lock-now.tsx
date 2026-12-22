import { ignoreRejection } from '@zgeoff/std';
import { use } from 'react';
import type { ReactNode } from 'react';
import { useCallWhenOn } from '../call/call-context';
import { ClientLockContext } from './client-lock-context';

interface LockNowProps {
  readonly className?: string;
}

export function LockNow(props: LockNowProps): ReactNode {
  const lock = use(ClientLockContext);
  const call = useCallWhenOn();

  if (lock?.state?.hasPasskey !== true) {
    return null;
  }

  const sessionID = lock.state.sessionID;

  const handleClick = async () => {
    const otherCall = await probeOtherCall(sessionID);

    if (
      ((call &&
        ['asking', 'starting', 'connecting', 'live', 'reconnecting'].includes(
          call.snapshot.phase,
        )) ||
        otherCall) &&
      !globalThis.confirm('Locking this browser will end your call. Lock now?')
    ) {
      return;
    }

    lock.lock();
  };

  return (
    <button
      name="lock-now"
      className={props.className}
      type="button"
      onClick={() => {
        ignoreRejection(
          handleClick(),
          'probeOtherCall handles a refused query, and the lock itself never throws',
        );
      }}
    >
      Lock now
    </button>
  );
}

async function probeOtherCall(sessionID: string) {
  try {
    const locks = await globalThis.navigator.locks?.query();

    return locks?.held?.some((entry) => entry.name === `nixie-call-${sessionID}`) ?? false;
  } catch {
    return true;
  }
}
