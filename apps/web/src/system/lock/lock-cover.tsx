import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { CatchBoundary } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { css } from '../../styled-system/css';
import { Pressable } from '../design/pressable/pressable.tsx';
import { describeRequestError } from '../errors/describe-request-error.ts';
import type { WebModule } from '../modules/types.ts';
import { AccessPanel } from '../session/access-panel.tsx';
import { pickSessionFailure } from '../session/pick-session-failure.ts';
import { pageStyles } from '../shell/page-styles.ts';
import type { NixieClient } from '../types.ts';
import { MESSAGE_PREFIX } from '../unsent/constants.ts';
import { describeLostMessages } from '../unsent/describe-lost-messages.ts';
import { removeUnsentMessages } from '../unsent/remove-unsent-messages.ts';
import { NixieClientContext } from '../utils/nixie-client-context.ts';
import { runUnlock } from './run-unlock.ts';
import type { AskedUnlock } from './run-unlock.ts';
import type { BrowserLock, LockState } from './types.ts';

export interface LockCoverProps {
  readonly nixie: NixieClient;
  readonly lock: BrowserLock;
  readonly state: Exclude<LockState, { kind: 'open' }>;

  // every module of the build, because a locked browser can't ask which ones it may use
  readonly modules: readonly WebModule<string>[];
  readonly onSignedOut: () => void;
}

const cover = css({
  backgroundColor: 'canvas',
  color: 'text',
  inset: '0',
  overflowY: 'auto',
  position: 'fixed',
  zIndex: '30',
});

// All that a locked browser shows: nothing of what nixie holds, the way back in, and the way out.
export function LockCover(props: LockCoverProps): ReactNode {
  const nixie = props.nixie;
  const state = props.state;
  const [queryClient] = useState(() => new QueryClient());

  useEffect(() => {
    const title = globalThis.document.title;

    globalThis.document.title = 'nixie';

    return () => {
      globalThis.document.title = title;
    };
  }, []);

  const parts = props.modules.flatMap((module) =>
    module.OnCover === undefined ? [] : [{ name: module.name, OnCover: module.OnCover }],
  );

  return (
    <main className={cover}>
      <AccessPanel
        heading="This browser is locked"
        besideWordmark={
          <svg aria-hidden="true" width="40" height="44" viewBox="0 0 40 44">
            <path
              d="M10 21V13a10 10 0 0 1 20 0v8"
              fill="none"
              stroke="currentColor"
              strokeWidth="4"
            />
            <rect
              x="3"
              y="16"
              width="34"
              height="25"
              rx="7"
              className={css({ fill: 'bright.yellow', stroke: 'border.block' })}
              strokeWidth="2.5"
            />
            <path
              d="M20 26v6"
              className={css({ stroke: 'text.onBright' })}
              strokeWidth="5"
              strokeLinecap="round"
            />
          </svg>
        }
        below={
          <QueryClientProvider client={queryClient}>
            <NixieClientContext value={nixie}>
              {parts.map((part) => (
                <CatchBoundary
                  errorComponent={() => null}
                  getResetKey={() => part.name}
                  key={part.name}
                >
                  <part.OnCover />
                </CatchBoundary>
              ))}
            </NixieClientContext>
          </QueryClientProvider>
        }
      >
        <LockProgress state={state} />
        <CoverActions
          lock={props.lock}
          nixie={nixie}
          onSignedOut={props.onSignedOut}
          state={state}
        />
      </AccessPanel>
    </main>
  );
}

function LockProgress(props: Pick<LockCoverProps, 'state'>): ReactNode {
  const state = props.state;

  if (state.kind === 'covered') {
    return <p role="status">Locking…</p>;
  }

  return state.isOnItsWay ? (
    <p role="status">
      nixie has not heard of this lock yet. It goes out by itself once nixie can be reached.
    </p>
  ) : null;
}

type CoverActionsProps = Omit<LockCoverProps, 'modules'>;

function CoverActions(props: CoverActionsProps): ReactNode {
  const lock = props.lock;
  const nixie = props.nixie;
  const [isOpening, setOpening] = useState(false);

  // apart, because a passkey sheet may never answer, and you can sign out meanwhile
  const [isSigningOut, setSigningOut] = useState(false);
  const [isAsking, setAsking] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const asked = useRef<AskedUnlock | null>(null);
  const canOpen = props.state.kind === 'locked' && !props.state.isOnItsWay;

  const open = async (): Promise<void> => {
    setOpening(true);
    setMessage(null);

    try {
      const ended = await runUnlock(nixie, lock, asked.current);

      asked.current = ended.kind === 'needs-press' ? ended.asked : null;

      if (ended.kind === 'needs-press') {
        setMessage('Press again to open the passkey sheet.');
      } else if (ended.kind === 'closed') {
        setMessage(ended.reason);
      }
    } catch (error) {
      setMessage(`This browser stays locked. ${describeRequestError(error)}`);

      // it may have opened, or your session may have ended
      lock.check();
    } finally {
      setOpening(false);
    }
  };

  const signOut = async (): Promise<void> => {
    setSigningOut(true);
    setMessage(null);

    try {
      await nixie.client.session.signOut({});
    } catch (error) {
      if (pickSessionFailure(error) !== 'signed-out') {
        setMessage(
          `Sign-out did not finish, so this browser stays signed in. ${describeRequestError(error)}`,
        );

        setSigningOut(false);

        return;
      }
    }

    const sessionID = lock.readSessionID();

    try {
      if (sessionID !== null) {
        await removeUnsentMessages(nixie.storage, sessionID);
      }
    } catch (error) {
      globalThis.reportError(error);
    }

    props.onSignedOut();
  };

  const lost = nixie.storage.listKeys(MESSAGE_PREFIX).length;

  return (
    <>
      <div className={css({ display: 'flex', flexWrap: 'wrap', gap: '3', alignItems: 'center' })}>
        {canOpen ? (
          <Pressable
            label="Open with your passkey"
            size="medium"
            kind="sky"
            aria-busy={isOpening}
            disabled={isOpening || isSigningOut}
            onClick={() => {
              void open();
            }}
          />
        ) : null}
        {isAsking ? (
          <p
            id="lock-sign-out-warning"
            role="status"
            className={css({
              textStyle: 'noteStrong',
              padding: '3',
              backgroundColor: 'bg.needsYou',
              borderRadius: 'panelField',
            })}
          >
            {describeLostMessages(lost)}
          </p>
        ) : null}
        <button
          aria-busy={isSigningOut}
          aria-describedby={isAsking ? 'lock-sign-out-warning' : undefined}
          className={pageStyles.button}
          disabled={isSigningOut}
          onClick={() => {
            if (lost > 0 && !isAsking) {
              setAsking(true);
            } else {
              void signOut();
            }
          }}
          type="button"
        >
          {isAsking ? `Sign out and remove ${lost === 1 ? 'it' : 'them'}` : 'Sign out'}
        </button>
      </div>
      <p className={pageStyles.muted}>
        Lost your passkey? Sign out and enrol this browser again with a new code.
      </p>
      {message === null ? null : <p role="alert">{message}</p>}
    </>
  );
}
