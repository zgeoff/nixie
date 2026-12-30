import { useInfiniteQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { runRead } from '../../system/act/run-read.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { reverseValues } from '../../system/utils/reverse-values.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';

export interface CallWordsProps {
  readonly threadID: string;

  // The last words load first while the call runs, and still show in the order they were said.
  readonly isNewestFirst: boolean;
}

const firstPage: string | null = null;
const PAGE_LINES = 50;

// What was said on a call, as its thread keeps it.
export function CallWords(props: CallWordsProps): ReactNode {
  const nixie = useNixieClient();
  const threadID = props.threadID;
  const isNewestFirst = props.isNewestFirst;

  const words = useInfiniteQuery({
    queryKey: [...buildOperationKey('threads.read'), 'call', threadID, isNewestFirst],
    queryFn: (context) =>
      runRead(nixie, 'threads.read', {
        threadID,
        limit: PAGE_LINES,
        ...(isNewestFirst ? { newestFirst: true } : {}),
        ...(context.pageParam === null ? {} : { after: context.pageParam }),
      }),
    initialPageParam: firstPage,
    getNextPageParam: (last) => last.next ?? undefined,
  });

  // A forgotten line leaves nothing to read.
  const loaded = (words.data?.pages.flatMap((page) => page.entries) ?? [])
    .filter((entry) => 'messageID' in entry)
    .filter((entry) => entry.text !== null);

  const lines = isNewestFirst ? reverseValues(loaded) : loaded;

  const more = words.hasNextPage ? (
    <button
      className={pageStyles.button}
      disabled={words.isFetchingNextPage}
      onClick={() => {
        void words.fetchNextPage();
      }}
      type="button"
    >
      Show more
    </button>
  ) : null;

  return (
    <section aria-label="Words of the call" className={pageStyles.stack}>
      {words.isPending ? <p className={pageStyles.muted}>Loading the words…</p> : null}
      {words.isError ? (
        <p role="alert">The words did not load. {describeRequestError(words.error)}</p>
      ) : null}
      {words.isSuccess && lines.length === 0 && !words.hasNextPage ? (
        <p className={pageStyles.muted}>Nobody has said anything yet.</p>
      ) : null}
      {isNewestFirst ? more : null}
      <ol className={pageStyles.list}>
        {lines.map((line) => (
          <li className={pageStyles.row} key={line.messageID}>
            <span className={pageStyles.muted}>
              {line.who === 'user' ? 'You' : 'nixie'} · <ShownTime atMs={line.atMs} />
            </span>
            <span>{line.text}</span>
          </li>
        ))}
      </ol>
      {isNewestFirst ? null : more}
    </section>
  );
}
