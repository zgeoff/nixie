import { ORPCError } from '@orpc/client';
import { createTanstackQueryUtils } from '@orpc/tanstack-query';
import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildBrowserClient } from '../client/build-browser-client.ts';
import { LiveProvider } from '../live/live-provider.tsx';
import { OutboxProvider } from '../outbox/outbox-provider.tsx';
import type { NixieClient } from '../types.ts';
import { NixieClientContext } from '../utils/nixie-client-context.ts';
import { startPlatformTimer } from '../utils/start-platform-timer.ts';
import { buildRouter } from './build-router.tsx';

export interface SignedInAppProps {
  readonly token: string;

  // runs when nixie refuses the token, or the owner signs out
  readonly onSignOut: (isRefused: boolean) => void;
}

// Everything the pages need, built once per token: the client, the query cache, the live stream,
// the outbox with the composer's draft, and the router. A refused token anywhere signs the owner out.
export function SignedInApp(props: SignedInAppProps): ReactNode {
  const [app] = useState(() => {
    const onError = (error: Error): void => {
      if (error instanceof ORPCError && error.code === 'UNAUTHORIZED') {
        props.onSignOut(true);
      }
    };

    const client = buildBrowserClient(props.token);

    const nixie: NixieClient = {
      client,
      queryUtils: createTanstackQueryUtils(client),
      now: () => Date.now(),
      startTimer: startPlatformTimer,
    };

    const queryClient = new QueryClient({
      queryCache: new QueryCache({ onError }),
      mutationCache: new MutationCache({ onError }),
      defaultOptions: { queries: { retry: 1 } },
    });

    const router = buildRouter({
      onSignOut: () => {
        props.onSignOut(false);
      },
    });

    return { nixie, queryClient, router };
  });

  return (
    <QueryClientProvider client={app.queryClient}>
      <NixieClientContext value={app.nixie}>
        <LiveProvider
          onRefused={() => {
            props.onSignOut(true);
          }}
        >
          <OutboxProvider
            onSignedOut={() => {
              props.onSignOut(true);
            }}
          >
            <RouterProvider router={app.router} />
          </OutboxProvider>
        </LiveProvider>
      </NixieClientContext>
    </QueryClientProvider>
  );
}
