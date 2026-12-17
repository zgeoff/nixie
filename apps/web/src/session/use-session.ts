import type { ContractClient } from '@heynixie/contract';
import { useCallback, useEffect, useRef, useState } from 'react';
import { match } from 'ts-pattern';
import { describeCallError } from '../errors/describe-call-error.ts';
import type { StartTimer } from '../utils/start-platform-timer.ts';
import { pickRetryDelay } from './pick-retry-delay.ts';
import { pickSessionFailure } from './pick-session-failure.ts';

// checking: the first look at the cookie. waiting: nixie is stopping or out of reach, so the tab
// keeps the session and looks again. signed-in carries a new generation for each enrolment, so
// each signed-in run starts with empty caches.
type SessionState =
  | { readonly kind: 'checking' }
  | { readonly kind: 'waiting'; readonly text: string; readonly attempt: number }
  | { readonly kind: 'signed-out'; readonly notice: string | null }
  | { readonly kind: 'signed-in'; readonly generation: number };

export interface Session {
  readonly state: SessionState;
  readonly checkAgain: () => void;
  readonly markSignedIn: () => void;
  readonly markSignedOut: (notice: string | null) => void;
}

// The tab never sees the session token: the HttpOnly cookie holds it. So the tab learns whether it
// is signed in by asking nixie for its sessions, which only a signed-in browser may list.
export function useSession(client: ContractClient, startTimer: StartTimer): Session {
  const [state, setState] = useState<SessionState>({ kind: 'checking' });
  const generation = useRef(0);
  const [check, setCheck] = useState(0);

  const markSignedIn = useCallback(() => {
    generation.current += 1;

    setState({ kind: 'signed-in', generation: generation.current });
  }, []);

  useEffect(() => {
    let isCurrent = true;

    const readSession = async (): Promise<void> => {
      try {
        await client.sessions.list({});
      } catch (error) {
        if (isCurrent) {
          setState((current) => pickStateAfterFailure(current, error));
        }

        return;
      }

      if (isCurrent) {
        markSignedIn();
      }
    };

    void readSession();

    return () => {
      isCurrent = false;
    };
  }, [client, check, markSignedIn]);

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

  return {
    state,
    checkAgain: () => {
      setCheck((current) => current + 1);
    },
    markSignedIn,
    markSignedOut: (notice) => {
      setState({ kind: 'signed-out', notice });
    },
  };
}

function pickStateAfterFailure(current: SessionState, error: unknown): SessionState {
  return match(pickSessionFailure(error))
    .with('signed-out', (): SessionState => ({ kind: 'signed-out', notice: null }))
    .otherwise((): SessionState => ({
      kind: 'waiting',
      text: describeCallError(error),
      attempt: current.kind === 'waiting' ? current.attempt + 1 : 0,
    }));
}
