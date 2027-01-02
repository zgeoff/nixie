import { useInfiniteQuery } from '@tanstack/react-query';
import { buildOperationKey } from '../../../system/act/build-operation-query.ts';
import { buildSearchOptions } from '../../../system/act/build-search-options.ts';
import { runRead } from '../../../system/act/run-read.ts';
import { useNixieClient } from '../../../system/utils/use-nixie-client.ts';

const firstPage: string | null = null;

export function useThreadList(query: string, view: 'recent' | 'archive') {
  const nixie = useNixieClient();
  const operation = query === '' ? 'conversation.list' : 'conversation.find';

  const threads = useInfiniteQuery({
    // A busy thread should not refetch every archive page after the user leaves the archive.
    queryKey: [...buildOperationKey(operation), query, view],
    ...buildSearchOptions(view),
    queryFn: (context) => {
      const cursor = context.pageParam === null ? {} : { cursor: context.pageParam };
      const options = { signal: context.signal };

      return query === ''
        ? runRead(nixie, 'conversation.list', cursor, options)
        : runRead(nixie, 'conversation.find', { ...cursor, query }, options);
    },
    initialPageParam: firstPage,
    getNextPageParam: (page) => page.next,
  });

  const rows = new Map(
    threads.data?.pages.flatMap((page) =>
      page.items.map((thread) => [thread.threadID, thread] as const),
    ),
  );

  return { threads, rows };
}
