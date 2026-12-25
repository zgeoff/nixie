import type { NixieClient as ContractNixieClient } from '@heynixie/contract';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { openBrowserSocket } from '../connections/open-browser-socket.ts';
import { browserPageView } from '../live/browser-page-view.ts';
import type { WebModule } from '../modules/types.ts';
import { browserPasskeyPrompts } from '../passkeys/browser-passkey-prompts.ts';
import { pickSessionFailure } from '../session/pick-session-failure.ts';
import { SignOutContext } from '../session/sign-out-context.ts';
import type { NixieClient } from '../types.ts';
import { browserTabStorage } from '../unsent/browser-tab-storage.ts';
import { NixieClientContext } from '../utils/nixie-client-context.ts';
import { startPlatformTimer } from '../utils/start-platform-timer.ts';

export interface SessionPageAppProps {
  readonly client: ContractNixieClient;
  readonly page: NonNullable<WebModule<string>['sessionPage']>;

  // the time in epoch milliseconds
  readonly now: () => number;
  readonly sessionSignal: AbortSignal;
  readonly onSignedOut: (notice: string | null) => void;
}

// The one page of a session that is no browser of yours. It opens no live feed, which nixie would
// refuse, and reads nothing that the page doesn't ask for.
export function SessionPageApp(props: SessionPageAppProps): ReactNode {
  const Page = props.page.Page;

  const [app] = useState(() => {
    const nixie: NixieClient = {
      client: props.client,
      now: props.now,
      storage: browserTabStorage,
      page: browserPageView,
      startTimer: startPlatformTimer,
      startLastingTimer: startPlatformTimer,
      sessionSignal: props.sessionSignal,
      openSocket: openBrowserSocket,

      // such a session adds no passkey
      passkeys: { prompts: browserPasskeyPrompts, request: () => Promise.resolve('left') },
    };

    return {
      nixie,
      queryClient: new QueryClient({ defaultOptions: { mutations: { networkMode: 'always' } } }),
    };
  });

  const signOut = async (): Promise<void> => {
    try {
      await props.client.session.signOut({});
    } catch (error) {
      if (pickSessionFailure(error) !== 'signed-out') {
        throw error;
      }
    }

    props.onSignedOut(null);
  };

  return (
    <QueryClientProvider client={app.queryClient}>
      <NixieClientContext value={app.nixie}>
        <SignOutContext value={signOut}>
          <Page
            onSignedOut={() => {
              props.onSignedOut('This screen was signed out.');
            }}
          />
        </SignOutContext>
      </NixieClientContext>
    </QueryClientProvider>
  );
}
