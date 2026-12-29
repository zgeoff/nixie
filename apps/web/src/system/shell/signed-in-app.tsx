import type { NixieClient as ContractNixieClient } from '@heynixie/contract';
import { ORPCError } from '@orpc/client';
import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { CatchBoundary, Matches, RouterContextProvider } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { YouContext } from '../actors/you-context.ts';
import { openBrowserSocket } from '../connections/open-browser-socket.ts';
import { describeRequestError } from '../errors/describe-request-error.ts';
import { browserPageView } from '../live/browser-page-view.ts';
import { LiveProvider } from '../live/live-provider.tsx';
import { BrowserLockContext } from '../lock/browser-lock-context.ts';
import type { BrowserLock } from '../lock/types.ts';
import type { WebModule } from '../modules/types.ts';
import { WebModulesContext } from '../modules/web-modules-context.ts';
import { browserPasskeyPrompts } from '../passkeys/browser-passkey-prompts.ts';
import { createPasskeyDesk } from '../passkeys/create-passkey-desk.ts';
import { PasskeyGate } from '../passkeys/passkey-gate.tsx';
import type { LaterSettings } from '../questions/build-later-times.ts';
import { pickRetryDelay } from '../session/pick-retry-delay.ts';
import { pickSessionFailure } from '../session/pick-session-failure.ts';
import { shouldRetryQuery } from '../session/should-retry-query.ts';
import { SignOutContext } from '../session/sign-out-context.ts';
import type { Actor } from '../session/use-session.ts';
import type { NixieClient } from '../types.ts';
import { browserTabStorage } from '../unsent/browser-tab-storage.ts';
import { removeUnsentMessages } from '../unsent/remove-unsent-messages.ts';
import { UnsentProvider } from '../unsent/unsent-provider.tsx';
import { NixieClientContext } from '../utils/nixie-client-context.ts';
import { startPlatformTimer } from '../utils/start-platform-timer.ts';
import { buildRouter } from './build-router.tsx';

export interface SignedInAppProps {
  readonly client: ContractNixieClient;
  readonly lock: BrowserLock;

  // the times to put a card off to, when the app sets its own
  readonly laterTimes?: LaterSettings;

  // the content modules this build includes, in the order the bar lists them
  readonly modules: readonly WebModule<string>[];

  // the time in epoch milliseconds, from the clock the entry point passes in
  readonly now: () => number;

  // the actor this session acts as
  readonly you: Actor;
  readonly sessionID: string;
  readonly sessionSignal: AbortSignal;

  // whether you signed in on this page just now, so nixie offers to add a passkey
  readonly isNewlySignedIn?: boolean;

  // runs when nixie refuses the session, with a notice for the enrol form, or when the owner
  // signs out, with none
  readonly onSignedOut: (notice: string | null) => void;
}

// Everything the pages need, built once per enrolment and once more after each unlock: the query cache, the live stream, each
// module's own state, and the router. A refused session anywhere signs the owner out; a stopping
// nixie keeps the session while the reads try again.
export function SignedInApp(props: SignedInAppProps): ReactNode {
  const [app] = useState(() => {
    const page = { isCleared: false, isGone: false, isSigningOut: false, hasEnded: false };

    // The one way out of the signed-in page. Several calls can be refused at once, and only the first
    // clears it, so none can clear the page of a later enrolment.
    const clearPage = (notice: string | null): void => {
      if (page.isCleared) {
        return;
      }

      page.isCleared = true;

      props.onSignedOut(notice);
    };

    // The live stream can end before the sign-out that ended it answers. The page waits for that
    // answer, because it drops the cookie, and could drop the one of a new enrolment.
    const endSession = (): void => {
      page.hasEnded = true;

      if (!page.isSigningOut) {
        clearPage(describeRequestError(new ORPCError('UNAUTHORIZED')));
      }
    };

    const onError = (error: Error): void => {
      const failure = pickSessionFailure(error);

      if (failure === 'signed-out') {
        endSession();
      } else if (failure === 'locked') {
        props.lock.cover();
      }
    };

    const desk = createPasskeyDesk();
    const tapOpener = props.modules.find((module) => module.tapOpener !== undefined)?.tapOpener;

    const nixie: NixieClient = {
      client: props.client,
      now: props.now,
      storage: browserTabStorage,
      page: browserPageView,
      openSocket: openBrowserSocket,
      ...(props.laterTimes === undefined ? {} : { laterTimes: props.laterTimes }),
      passkeys: {
        prompts: browserPasskeyPrompts,
        request: desk.request,
        ...(tapOpener === undefined ? {} : { tapOpener }),
      },

      // a press that waits to go out again ends with the session that made it, and at a lock
      startTimer: (onTimeout, delayMs) =>
        startPlatformTimer(() => {
          if (!page.isCleared && !page.isGone) {
            onTimeout();
          }
        }, delayMs),
      startLastingTimer: startPlatformTimer,
      sessionSignal: props.sessionSignal,
    };

    const queryClient = new QueryClient({
      queryCache: new QueryCache({ onError }),
      mutationCache: new MutationCache({ onError }),
      defaultOptions: {
        queries: { retry: shouldRetryQuery, retryDelay: pickRetryDelay },

        // by default a press made offline waits for the network, and says nothing
        mutations: { networkMode: 'always' },
      },
    });

    // Signing out ends the session on nixie first, so a failed sign-out leaves the owner signed
    // in and says so. A session known to have ended counts as signed out.
    const signOut = async (): Promise<void> => {
      page.isSigningOut = true;

      try {
        await props.client.session.signOut({});
      } catch (error) {
        if (!page.hasEnded && pickSessionFailure(error) !== 'signed-out') {
          page.isSigningOut = false;
          throw error;
        }
      }

      // the words you wrote leave this browser with the session
      try {
        await removeUnsentMessages(nixie.storage, props.sessionID);
      } catch (error) {
        globalThis.reportError(error);
      }

      clearPage(null);
    };

    return {
      nixie,
      desk,
      queryClient,
      signOut,
      router: buildRouter({ signOut }, props.modules),
      endSession,
      page,
    };
  });

  useEffect(() => {
    const page = app.page;

    page.isGone = false;

    return () => {
      page.isGone = true;

      // A lock leaves nothing that nixie told the page in its memory. Later, because React takes a page
      // down and up again at once in development.
      queueMicrotask(() => {
        if (page.isGone) {
          app.queryClient.clear();
        }
      });
    };
  }, [app]);

  // a module whose provider throws loses its own pages alone
  const pages = props.modules.reduceRight<ReactNode>(
    (children, module) =>
      module.Provider === undefined ? (
        children
      ) : (
        <CatchBoundary
          errorComponent={() => children}
          getResetKey={() => module.name}
          key={module.name}
        >
          <module.Provider onSignedOut={app.endSession}>{children}</module.Provider>
        </CatchBoundary>
      ),
    <Matches />,
  );

  return (
    <QueryClientProvider client={app.queryClient}>
      <NixieClientContext value={app.nixie}>
        <YouContext value={props.you}>
          <WebModulesContext value={props.modules}>
            <BrowserLockContext value={props.lock}>
              <LiveProvider onLocked={props.lock.cover} onRefused={app.endSession}>
                <UnsentProvider onSignedOut={app.endSession} sessionID={props.sessionID}>
                  <SignOutContext value={app.signOut}>
                    <RouterContextProvider router={app.router}>{pages}</RouterContextProvider>
                  </SignOutContext>
                  <PasskeyGate desk={app.desk} isNewlySignedIn={props.isNewlySignedIn === true} />
                </UnsentProvider>
              </LiveProvider>
            </BrowserLockContext>
          </WebModulesContext>
        </YouContext>
      </NixieClientContext>
    </QueryClientProvider>
  );
}
