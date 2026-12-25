import type { NixieClient as ContractNixieClient } from '@heynixie/contract';
import type { ReactNode } from 'react';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { match } from 'ts-pattern';
import { css } from '../../styled-system/css';
import { openBrowserSocket } from '../connections/open-browser-socket.ts';
import { browserPageView } from '../live/browser-page-view.ts';
import { LockCover } from '../lock/lock-cover.tsx';
import type { BrowserLock } from '../lock/types.ts';
import { pickUsableModules } from '../modules/pick-usable-modules.ts';
import type { WebModule } from '../modules/types.ts';
import { browserPasskeyPrompts } from '../passkeys/browser-passkey-prompts.ts';
import type { LaterSettings } from '../questions/build-later-times.ts';
import { EnrolForm } from '../session/enrol-form.tsx';
import { SessionWait } from '../session/session-wait.tsx';
import { useSession } from '../session/use-session.ts';
import { makeSignInFinish } from '../sign-in/make-sign-in-finish.ts';
import { SignInFinishContext } from '../sign-in/sign-in-finish-context.ts';
import type { SignInReturn } from '../sign-in/types.ts';
import type { NixieClient } from '../types.ts';
import { browserTabStorage } from '../unsent/browser-tab-storage.ts';
import { startPlatformTimer } from '../utils/start-platform-timer.ts';
import { SessionPageApp } from './session-page-app.tsx';
import { SignedInApp } from './signed-in-app.tsx';

export interface WebAppProps {
  readonly client: ContractNixieClient;
  readonly modules: readonly WebModule<string>[];
  readonly lock: BrowserLock;

  // the times to put a card off to, when the app sets its own
  readonly laterTimes?: LaterSettings;

  // the time in epoch milliseconds
  readonly now: () => number;

  // what an outside service sent this browser back with, or null for a page opened any other way
  readonly signInReturn: SignInReturn | null;
}

// The page keeps its scroll and its fields under the cover, and nothing in it shows or takes a key.
const underCover = css({ visibility: 'hidden' });

// The whole client: the form that signs this browser in, the pages, and the cover of a lock.
export function WebApp(props: WebAppProps): ReactNode {
  const client = props.client;
  const lock = props.lock;
  const now = props.now;
  const session = useSession(client, lock, now, startPlatformTimer);
  const [isNewlySignedIn, setNewlySignedIn] = useState(false);
  const lockState = useSyncExternalStore(lock.subscribe, lock.readState);

  useEffect(() => lock.start(session.checkAgain), [lock, session.checkAgain]);

  const coverNixie = useMemo(
    (): NixieClient => ({
      client,
      now,
      storage: browserTabStorage,
      page: browserPageView,
      startTimer: startPlatformTimer,
      startLastingTimer: startPlatformTimer,
      sessionSignal: session.signal,
      openSocket: openBrowserSocket,

      // a locked browser adds no passkey
      passkeys: { prompts: browserPasskeyPrompts, request: () => Promise.resolve('left') },
    }),
    [client, now, session.signal],
  );

  // above the pages, which a lock takes down
  const [finishSignIn] = useState(() => makeSignInFinish(client, props.signInReturn));

  const endSession = (notice: string | null): void => {
    session.markSignedOut(notice);
    lock.end();
  };

  const cover =
    lockState.kind === 'open' ? null : (
      <LockCover
        lock={lock}
        modules={props.modules}
        nixie={coverNixie}
        onSignedOut={() => {
          endSession(null);
        }}
        state={lockState}
      />
    );

  if (lockState.kind === 'locked') {
    return cover;
  }

  const page = match(session.state)
    .with({ kind: 'checking' }, () => null)
    .with({ kind: 'waiting' }, (waiting) => (
      <SessionWait onRetry={session.checkAgain} text={waiting.text} />
    ))
    .with({ kind: 'signed-out' }, (signedOut) => (
      <EnrolForm
        client={client}
        notice={signedOut.notice}
        onEnrolled={() => {
          setNewlySignedIn(true);

          session.checkAgain();
        }}
      />
    ))
    .with({ kind: 'signed-in' }, (signedIn) => {
      const sessionPage = props.modules.find(
        (module) => module.sessionPage?.sessionKind === signedIn.sessionKind,
      )?.sessionPage;

      return sessionPage === undefined ? (
        <SignedInApp
          client={client}
          isNewlySignedIn={isNewlySignedIn}
          key={signedIn.generation}
          lock={lock}
          {...(props.laterTimes === undefined ? {} : { laterTimes: props.laterTimes })}
          modules={pickUsableModules(props.modules, signedIn.heldOperations)}
          now={now}
          onSignedOut={endSession}
          sessionID={signedIn.sessionID}
          sessionSignal={session.signal}
          you={signedIn.you}
        />
      ) : (
        <SessionPageApp
          client={client}
          key={signedIn.generation}
          now={now}
          onSignedOut={endSession}
          page={sessionPage}
          sessionSignal={session.signal}
        />
      );
    })
    .exhaustive();

  const isCovered = cover !== null;

  return (
    <>
      <div className={isCovered ? underCover : undefined} inert={isCovered}>
        <SignInFinishContext value={finishSignIn}>{page}</SignInFinishContext>
      </div>
      {cover}
    </>
  );
}
