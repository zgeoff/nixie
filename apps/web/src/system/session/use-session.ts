import type { NixieClient } from '@heynixie/contract';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { match } from 'ts-pattern';
import { describeRequestError } from '../errors/describe-request-error.ts';
import type { BrowserLock } from '../lock/types.ts';
import type { StartTimer } from '../utils/start-platform-timer.ts';
import { createSessionEnd } from './create-session-end.ts';
import { pickRetryDelay } from './pick-retry-delay.ts';
import { pickSessionFailure } from './pick-session-failure.ts';

export interface Actor {
  readonly id: string;
  readonly label: string;
}

// Who the session acts as, and the operations it may run.
interface SignedInAs {
  readonly sessionID: string;
  readonly sessionKind: string;
  readonly you: Actor;
  readonly heldOperations: ReadonlySet<string>;
}

// checking: the first look at the cookie. waiting: nixie is stopping or out of reach, so the tab
// keeps the session and looks again. signed-in carries a new generation for each enrolment and each
// unlock, so each signed-in run starts with empty caches.
type SessionState =
  | { readonly kind: 'checking' }
  | { readonly kind: 'waiting'; readonly text: string; readonly attempt: number }
  | { readonly kind: 'signed-out'; readonly notice: string | null }
  | ({ readonly kind: 'signed-in'; readonly generation: number } & SignedInAs);

export interface Session {
  readonly state: SessionState;
  readonly checkAgain: () => void;
  readonly markSignedOut: (notice: string | null) => void;

  // aborts when the session of this render ends, and a new one follows for the next session
  readonly signal: AbortSignal;
}

// The tab never sees the session token: the HttpOnly cookie holds it. So the tab learns whether it
// is signed in by asking nixie for its current session, which only a signed-in browser has.
// A locked browser may ask nothing else, so the rest waits until the lock is open.
export function useSession(
  client: NixieClient,
  lock: BrowserLock,
  now: () => number,
  startTimer: StartTimer,
): Session {
  const [sessionEnd] = useState(createSessionEnd);
  const [signal, setSignal] = useState(sessionEnd.readSignal);
  const [state, setState] = useState<SessionState>({ kind: 'checking' });
  const generation = useRef(0);
  const [check, setCheck] = useState(0);

  // whether the page knows that you signed out, so the end of a lock asks nixie nothing
  const isSignedOut = useRef(false);
  const isLocked = useSyncExternalStore(lock.subscribe, () => lock.readState().kind === 'locked');

  useEffect(() => {
    let isCurrent = true;

    const readSession = async (): Promise<void> => {
      const askedAtMs = now();
      let as: SignedInAs;

      try {
        const current = await client.session.current({});

        if (!isCurrent) {
          return;
        }

        sessionEnd.begin(current.sessionID);

        setSignal(sessionEnd.readSignal());

        lock.begin(current.sessionID, current.lock, askedAtMs);

        if (lock.readState().kind === 'locked') {
          return;
        }

        const listed = await client.list({});

        as = {
          sessionID: current.sessionID,
          sessionKind: current.sessionKind,
          you: current.actor,
          heldOperations: new Set(listed.operations.map((listing) => listing.operation)),
        };
      } catch (error) {
        // it locked since, so ask nixie how the lock stands
        if (isCurrent && pickSessionFailure(error) === 'locked') {
          lock.check();
        }

        if (isCurrent && pickSessionFailure(error) === 'signed-out') {
          sessionEnd.end();

          setSignal(sessionEnd.readSignal());
        }

        if (isCurrent) {
          setState((current) => pickStateAfterFailure(current, error));
        }

        return;
      }

      if (isCurrent) {
        generation.current += 1;

        setState({ kind: 'signed-in', generation: generation.current, ...as });
      }
    };

    if (isLocked) {
      setState({ kind: 'checking' });
    } else if (!isSignedOut.current) {
      void readSession();
    }

    return () => {
      isCurrent = false;
    };
  }, [client, check, isLocked, lock, now, sessionEnd]);

  const attempt = state.kind === 'waiting' ? state.attempt : null;

  useEffect(() => {
    const stopTimer =
      attempt === null
        ? null
        : startTimer(() => {
            setCheck((current) => current + 1);
          }, pickRetryDelay(attempt));

    return () => {
      stopTimer?.();
    };
  }, [attempt, startTimer]);

  // the lock keeps the first one it is given
  const checkAgain = useCallback(() => {
    isSignedOut.current = false;

    setCheck((current) => current + 1);
  }, []);

  return {
    state,
    checkAgain,
    markSignedOut: (notice) => {
      isSignedOut.current = true;

      sessionEnd.end();

      setSignal(sessionEnd.readSignal());
      setState({ kind: 'signed-out', notice });
    },
    signal,
  };
}

function pickStateAfterFailure(current: SessionState, error: unknown): SessionState {
  return match(pickSessionFailure(error))
    .with('signed-out', (): SessionState => ({ kind: 'signed-out', notice: null }))
    .otherwise((): SessionState => ({
      kind: 'waiting',
      text: describeRequestError(error),
      attempt: current.kind === 'waiting' ? current.attempt + 1 : 0,
    }));
}
