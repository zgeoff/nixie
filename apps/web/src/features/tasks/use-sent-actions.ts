import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { readAgain } from '../../system/act/read-again.ts';
import { HELD_ACTIONS_KEY } from '../../system/activity/constants.ts';
import type { ActionRecord } from '../../system/activity/types.ts';
import { ERASED_EVENT_KIND } from '../../system/live/constants.ts';
import { useLiveFeed } from '../../system/live/use-live-feed.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { readSentActions } from './read-sent-actions.ts';

const sentKey = [...HELD_ACTIONS_KEY, 'sent-messages'];

// What a message to a task writes: one on the task's thread, or one kept for its next start.
const sentEventKinds: ReadonlySet<string> = new Set(['threads.delivered', 'tasks.message-kept']);

export function useSentActions(threadID: string, sinceMs: number | null, placeAtMs?: number) {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const feed = useLiveFeed();

  // How many erases this page heard of. The lines show only what was read after the last of them, so a
  // forgotten name goes at once, also while the page holds an older read in place of one on its way.
  const [erasures, setErasures] = useState(0);
  const isShown = sinceMs !== null;

  const read = useQuery({
    queryKey: [...sentKey, threadID, erasures, sinceMs, placeAtMs],
    queryFn: (context) =>
      readSentActions(nixie, { threadID, fromMs: sinceMs ?? 0, placeAtMs }, context.signal),
    enabled: isShown,

    // Keep earlier lines in the cache while loading more history so a local forget clears them too.
    initialData: () =>
      queryClient.getQueriesData<readonly ActionRecord[]>({
        queryKey: [...sentKey, threadID, erasures],
        type: 'active',
      })[0]?.[1],
    refetchOnWindowFocus: false,
    staleTime: 0,

    // The words leave with the page, so a forget made elsewhere leaves none to come back to.
    gcTime: 0,
  });

  useEffect(
    () =>
      isShown
        ? feed.addReader({
            operation: 'kernel.activity',
            shouldRead: (event) =>
              sentEventKinds.has(event.eventKind) ||
              (event.eventKind === ERASED_EVENT_KIND &&
                ['kernel.action', 'tasks.task', 'threads.message'].includes(event.subject.type)),
            dropErased: () => {
              setErasures((count) => count + 1);
            },
            read: () => readAgain(queryClient, [...sentKey, threadID]),
          })
        : undefined,
    [feed, isShown, queryClient, threadID],
  );

  return read;
}
