import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { buildActKey, buildActQuery } from '../../system/act/build-act-query.ts';
import { readAgain } from '../../system/act/read-again.ts';
import { liveFallbackMs } from '../../system/live/create-live-feed.ts';
import { useLiveFeed } from '../../system/live/use-live-feed.ts';
import { useLiveUnavailable } from '../../system/live/use-live-unavailable.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { conversationThreadID } from './constants.ts';
import { findTurnTrouble } from './find-turn-trouble.ts';
import { shouldReadTrouble } from './should-read-trouble.ts';
import type { TurnTrouble } from './types.ts';

// What went wrong with the conversation's last turns, read as the stream opens and on each event that
// may change it.
export function useTurnTrouble(): TurnTrouble {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const feed = useLiveFeed();
  const isLiveUnavailable = useLiveUnavailable();

  const transcript = useQuery({
    ...buildActQuery(nixie, 'agent.transcript', { threadID: conversationThreadID }),
    refetchInterval: isLiveUnavailable ? liveFallbackMs : false,
    refetchOnWindowFocus: false,
  });

  const trouble = findTurnTrouble(transcript.data ?? []);
  const latest = useRef(trouble);

  latest.current = trouble;

  useEffect(
    () =>
      feed.subscribe((event) => {
        const isStale =
          event.kind === 'opened' ||
          (event.kind === 'event' && shouldReadTrouble(event.event, latest.current));

        return isStale
          ? readAgain(queryClient, buildActKey('agent.transcript'))
          : Promise.resolve(true);
      }),
    [feed, queryClient],
  );

  return trouble;
}
