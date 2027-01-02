import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import type { InfiniteData } from '@tanstack/react-query';
import { useEffect } from 'react';
import { buildOperationKey } from '../../../system/act/build-operation-query.ts';
import { readAgain } from '../../../system/act/read-again.ts';
import { runRead } from '../../../system/act/run-read.ts';
import { ERASED_EVENT_KIND } from '../../../system/live/constants.ts';
import { useLiveFeed } from '../../../system/live/use-live-feed.ts';
import { pickField } from '../../../system/utils/pick-field.ts';
import { useNixieClient } from '../../../system/utils/use-nixie-client.ts';
import type { ThreadID } from '../types.ts';
import type { ThreadRead } from './types.ts';

const firstPage: string | null = null;

export function useThreadHistory(threadID: ThreadID, onErased: (messageID: string) => void) {
  const nixie = useNixieClient();
  const feed = useLiveFeed();
  const queryClient = useQueryClient();
  const queryKey = [...buildOperationKey('conversation.read-thread'), threadID];

  const history = useInfiniteQuery({
    queryKey,
    queryFn: async (context): Promise<ThreadRead> => {
      const pageParam = context.pageParam;
      const signal = context.signal;

      const page = await runRead(
        nixie,
        'conversation.read-thread',
        { threadID, ...(pageParam === null ? {} : { beforeMessageID: pageParam }) },
        { signal },
      );

      signal.throwIfAborted();

      return page;
    },
    initialPageParam: firstPage,
    getNextPageParam: (page) => page.next ?? undefined,
    meta: { hasLiveReader: true },
    gcTime: 0,
    refetchOnWindowFocus: false,
  });

  useEffect(
    () =>
      feed.addReader({
        operation: 'conversation.read-thread',
        shouldRead: (event) => {
          const historyData = queryClient.getQueryData<InfiniteData<ThreadRead>>([
            ...buildOperationKey('conversation.read-thread'),
            threadID,
          ]);

          const page = historyData?.pages[0];
          const publicID = page?.thread.threadID ?? threadID;

          if (
            event.eventKind === 'conversation.thread-renamed' ||
            event.eventKind === 'conversation.thread-heartbeat-changed'
          ) {
            // An inbox link resolves to the public thread only after the first read.
            return page === undefined || event.subject.id === page.thread.threadID;
          }

          const eventThreadID = pickField(event.clear, 'threadID');

          return (
            eventThreadID === publicID ||
            eventThreadID === threadID ||
            event.subject.id === publicID ||
            event.subject.id === threadID ||
            event.eventKind === 'conversation.model-changed' ||
            ((event.eventKind === 'threads.said' ||
              (event.eventKind === 'threads.delivered' &&
                pickField(event.clear, 'isForUser') === true)) &&
              isInboxOf(historyData, eventThreadID)) ||
            (event.eventKind === ERASED_EVENT_KIND &&
              (event.subject.type === 'conversation.message' ||
                event.subject.type === 'threads.message'))
          );
        },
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

// Until the first page names the thread's inboxes, any inbox may be one of them.
function isInboxOf(history: InfiniteData<ThreadRead> | undefined, inboxID: unknown): boolean {
  const page = history?.pages[0];

  return (
    page === undefined ||
    [...page.thread.participants, ...(page.departedParticipants ?? [])].some(
      (participant) => participant.inboxID === inboxID,
    )
  );
}
