import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { buildOperationKey } from '../../../system/act/build-operation-query.ts';
import { readAgain } from '../../../system/act/read-again.ts';
import { runRead } from '../../../system/act/run-read.ts';
import { ERASED_EVENT_KIND } from '../../../system/live/constants.ts';
import { useLiveFeed } from '../../../system/live/use-live-feed.ts';
import { pickField } from '../../../system/utils/pick-field.ts';
import { useNixieClient } from '../../../system/utils/use-nixie-client.ts';
import type { ThreadRead } from './types.ts';

const firstPage: string | null = null;

export function useThreadHistory(threadID: string, onErased: (messageID: string) => void) {
  const nixie = useNixieClient();
  const feed = useLiveFeed();
  const queryClient = useQueryClient();
  const queryKey = [...buildOperationKey('conversation.read-thread'), threadID];

  const history = useInfiniteQuery({
    queryKey,
    queryFn: async (context): Promise<ThreadRead> => {
      const pageParam = context.pageParam;
      const signal = context.signal;

      const page = await runRead(nixie, 'conversation.read-thread', {
        threadID,
        ...(pageParam === null ? {} : { beforeMessageID: pageParam }),
      });

      signal.throwIfAborted();

      return page;
    },
    initialPageParam: firstPage,
    getNextPageParam: (page) => page.next ?? undefined,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });

  useEffect(
    () =>
      feed.addReader({
        operation: 'conversation.read-thread',
        shouldRead: (event) =>
          pickField(event.clear, 'threadID') === threadID ||
          event.subject.id === threadID ||
          event.eventKind === 'threads.said' ||
          event.subject.type === 'conversation.membership' ||
          (event.eventKind === ERASED_EVENT_KIND &&
            (event.subject.type === 'conversation.message' ||
              event.subject.type === 'threads.message')),
        dropErased: (event) => {
          if (
            event.subject.type === 'conversation.message' ||
            event.subject.type === 'threads.message'
          ) {
            onErased(event.subject.id);
          }
        },
        read: async () => {
          const key = [...buildOperationKey('conversation.read-thread'), threadID];
          const before = queryClient.getQueryState(key)?.dataUpdateCount ?? 0;

          const isCurrent = await readAgain(queryClient, key);

          const after = queryClient.getQueryState(key);

          // Posting can replace this read while the previous page is still on screen.
          return isCurrent && (after === undefined || after.dataUpdateCount > before);
        },
      }),
    [feed, onErased, queryClient, threadID],
  );

  return { history, queryKey };
}
