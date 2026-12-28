import { useInfiniteQuery } from '@tanstack/react-query';
import { useCallback, useEffect } from 'react';
import invariant from 'tiny-invariant';
import { buildOperationKey } from '../../../system/act/build-operation-query.ts';
import { runRead } from '../../../system/act/run-read.ts';
import { useNixieClient } from '../../../system/utils/use-nixie-client.ts';
import type { Message } from '../types.ts';
import type { ThreadHistoryPage } from './types.ts';

export interface ThreadHistory {
  // how the thread stands, from the newest page; undefined until one is read
  readonly thread: ThreadHistoryPage | undefined;

  // oldest first
  readonly messages: readonly Message[];
  readonly error: Error | null;
  readonly hasEarlier: boolean;
  readonly isEarlierLoading: boolean;
  readonly readEarlier: () => void;
  readonly readAgain: () => void;
}

const FIRST_PAGE: string | null = null;

// A thread's permitted messages, a page at a time from the newest. Reads earlier pages by itself until
// it holds the message that a link names.
export function useThreadHistory(threadID: string, linkedMessageID?: string): ThreadHistory {
  const nixie = useNixieClient();

  const pages = useInfiniteQuery({
    queryKey: [...buildOperationKey('conversation.history'), 'pages', threadID],
    queryFn: async (context): Promise<ThreadHistoryPage> => {
      const read = await runRead(nixie, 'conversation.history', {
        threadID,
        newest: true,
        ...(context.pageParam === null ? {} : { cursor: context.pageParam }),
      });

      invariant('items' in read, 'a read that names no message answers a page');

      return read;
    },
    initialPageParam: FIRST_PAGE,
    getNextPageParam: (page) => page.next,
  });

  const messages = (pages.data?.pages ?? []).toReversed().flatMap((page) => page.items);

  const isSeeking =
    linkedMessageID !== undefined &&
    pages.hasNextPage &&
    !pages.isFetching &&
    !pages.isError &&
    !messages.some((message) => message.messageID === linkedMessageID);

  const fetchNextPage = pages.fetchNextPage;

  useEffect(() => {
    if (isSeeking) {
      void fetchNextPage();
    }
  }, [isSeeking, fetchNextPage]);

  const refetch = pages.refetch;

  const readAgain = useCallback(() => {
    void refetch();
  }, [refetch]);

  return {
    thread: pages.data?.pages[0],
    messages,
    error: pages.error,
    hasEarlier: pages.hasNextPage,
    isEarlierLoading: pages.isFetchingNextPage,
    readEarlier: () => {
      void fetchNextPage();
    },
    readAgain,
  };
}
