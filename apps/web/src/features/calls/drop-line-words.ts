import type { OutputOf } from '@heynixie/contract';
import type { InfiniteData, QueryClient } from '@tanstack/react-query';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { readAgain } from '../../system/act/read-again.ts';
import { CALL_LINE_KEY, CALL_WORDS_KEY } from './constants.ts';

type Words = OutputOf<'threads.read'>;

// Drops the words of a forgotten line from what the page holds, because the next read can fail.
// Cancel pending reads before they can restore the old words.
export async function dropLineWords(queryClient: QueryClient, messageID: string): Promise<boolean> {
  const expanded = [...CALL_LINE_KEY, messageID];
  await Promise.all([
    queryClient.cancelQueries({ queryKey: CALL_WORDS_KEY }),
    queryClient.cancelQueries({ queryKey: expanded }),
  ]);
  queryClient.removeQueries({ queryKey: expanded });

  queryClient.setQueriesData<InfiniteData<Words>>({ queryKey: CALL_WORDS_KEY }, (words) =>
    words === undefined
      ? undefined
      : {
          ...words,
          pages: words.pages.map((page) => ({
            ...page,
            entries: page.entries.map((entry) =>
              'messageID' in entry && entry.messageID === messageID
                ? { ...entry, text: null }
                : entry,
            ),
          })),
        },
  );

  return readAgain(queryClient, buildOperationKey('threads.read'));
}
