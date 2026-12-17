import type { ContractClient } from '@heynixie/contract';
import { ORPCError } from '@orpc/client';
import { createTanstackQueryUtils } from '@orpc/tanstack-query';
import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { describeCallError } from '../errors/describe-call-error.ts';
import { LiveProvider } from '../live/live-provider.tsx';
import { OutboxProvider } from '../outbox/outbox-provider.tsx';
import { pickRetryDelay } from '../session/pick-retry-delay.ts';
import { pickSessionFailure } from '../session/pick-session-failure.ts';
import { shouldRetryQuery } from '../session/should-retry-query.ts';
import type { NixieClient } from '../types.ts';
import { NixieClientContext } from '../utils/nixie-client-context.ts';
import { startPlatformTimer } from '../utils/start-platform-timer.ts';
import { buildRouter } from './build-router.tsx';

export interface SignedInAppProps {
  readonly client: ContractClient;

  // the time in epoch milliseconds, from the clock the entry point passes in
  readonly now: () => number;

  // runs when nixie refuses the session, with a notice for the enrol form, or when the owner
  // signs out, with none
  readonly onSignedOut: (notice: string | null) => void;
}

// Everything the pages need, built once per enrolment: the query cache, the live stream, the
// outbox with the composer's draft, and the router. A refused session anywhere signs the owner out;
// a stopping nixie keeps the session while the reads try again.
export function SignedInApp(props: SignedInAppProps): ReactNode {
  const [app] = useState(() => {
    const endSession = (): void => {
      props.onSignedOut(describeCallError(new ORPCError('UNAUTHORIZED')));
    };

    const onError = (error: Error): void => {
      if (pickSessionFailure(error) === 'signed-out') {
        endSession();
      }
    };

    const nixie: NixieClient = {
      client: props.client,
      queryUtils: createTanstackQueryUtils(props.client),
      now: props.now,
      startTimer: startPlatformTimer,
    };

    const queryClient = new QueryClient({
      queryCache: new QueryCache({ onError }),
      mutationCache: new MutationCache({ onError }),
      defaultOptions: { queries: { retry: shouldRetryQuery, retryDelay: pickRetryDelay } },
    });

    // Signing out ends the session on nixie first, so a failed sign-out leaves the owner signed
    // in and says so. A session nixie already ended counts as signed out.
    const signOut = async (): Promise<void> => {
      try {
        await props.client.sessions.signOut({});
      } catch (error) {
        if (pickSessionFailure(error) !== 'signed-out') {
          throw error;
        }
      }

      props.onSignedOut(null);
    };

    return { nixie, queryClient, router: buildRouter({ signOut }), endSession };
  });

  return (
    <QueryClientProvider client={app.queryClient}>
      <NixieClientContext value={app.nixie}>
        <LiveProvider onRefused={app.endSession}>
          <OutboxProvider onSignedOut={app.endSession}>
            <RouterProvider router={app.router} />
          </OutboxProvider>
        </LiveProvider>
      </NixieClientContext>
    </QueryClientProvider>
  );
}
