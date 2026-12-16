import type { QueryClient, QueryKey } from '@tanstack/react-query';
import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { createLiveFeed } from './create-live-feed.ts';
import { LiveFeedContext } from './live-feed-context.ts';
import { subscribeToBrowserWake } from './subscribe-to-browser-wake.ts';

export interface LiveProviderProps {
  readonly children: ReactNode;
  readonly onRefused: () => void;
}

// Holds the tab's one live stream above every page, so a route change keeps it open.
export function LiveProvider(props: LiveProviderProps): ReactNode {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();

  const [feed] = useState(() =>
    createLiveFeed({
      follow: (input, signal) => nixie.client.live.follow(input, { signal }),
      startTimer: nixie.startTimer,
      onRefused: props.onRefused,
      subscribeToWake: subscribeToBrowserWake,
      invalidate: (topics) => {
        for (const topic of topics) {
          void readTopicAgain(queryClient, nixie.queryUtils[topic].key());
        }
      },
    }),
  );

  useEffect(() => feed.retain(), [feed]);

  return <LiveFeedContext value={feed}>{props.children}</LiveFeedContext>;
}

// A read in flight may hold the state from before the change. A read that already has data is
// replaced by the new one, but a first read with no data yet is reused, so it is cancelled first.
async function readTopicAgain(queryClient: QueryClient, queryKey: QueryKey): Promise<void> {
  await queryClient.cancelQueries({ queryKey });
  await queryClient.invalidateQueries({ queryKey });
}
