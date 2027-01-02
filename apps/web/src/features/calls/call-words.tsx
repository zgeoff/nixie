import { Empty, LoadMore, Loading } from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { runRead } from '../../system/act/run-read.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { CallLine } from './call-line.tsx';
import { CALL_WORDS_KEY } from './constants.ts';

interface CallWordsProps {
  readonly threadID: string;
  readonly agentName: string | undefined;
  readonly hasEnded: boolean;

  // The last words load first while the call runs, and still show in the order they were said.
  readonly isNewestFirst: boolean;
}

const firstPage: string | null = null;
const PAGE_LINES = 50;

interface WantedPage {
  readonly threadID: string;
  readonly isNewestFirst: boolean;
  readonly pageCount: number;
}

// What was said on a call, as its thread keeps it.
export function CallWords(props: CallWordsProps): ReactNode {
  const nixie = useNixieClient();
  const threadID = props.threadID;
  const isNewestFirst = props.isNewestFirst;
  const requested = useRef<WantedPage | null>(null);

  const words = useInfiniteQuery({
    queryKey: [...CALL_WORDS_KEY, threadID, isNewestFirst],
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

  // A speech event replaces an in-flight page read. Resume from the refreshed cursor.
  const pageCount = words.data?.pages.length ?? 0;
  const fetchNextPage = words.fetchNextPage;
  const hasNextPage = words.hasNextPage;
  const isFetching = words.isFetching;
  const isError = words.isError;

  useEffect(() => {
    const wanted = requested.current;

    if (wanted === null) {
      return;
    }

    if (
      wanted.threadID !== threadID ||
      wanted.isNewestFirst !== isNewestFirst ||
      pageCount >= wanted.pageCount ||
      !hasNextPage ||
      (isError && !isFetching)
    ) {
      requested.current = null;
    } else if (!isFetching) {
      void fetchNextPage({ cancelRefetch: false });
    }
  }, [
    threadID,
    isNewestFirst,
    pageCount,
    hasNextPage,
    isError,
    isFetching,
    fetchNextPage,
    words.dataUpdatedAt,
    words.errorUpdatedAt,
  ]);

  const loaded = (words.data?.pages.flatMap((page) => page.entries) ?? []).filter(
    (entry) => 'messageID' in entry,
  );

  const lines = isNewestFirst ? loaded.toReversed() : loaded;

  const more = words.hasNextPage ? (
    <LoadMore
      failure={
        words.isFetchNextPageError
          ? `The next words did not load. ${describeRequestError(words.error)}`
          : undefined
      }
      isLoading={words.isFetching}
      label={isNewestFirst ? 'Show earlier words' : 'Show more'}
      onLoad={() => {
        requested.current = { threadID, isNewestFirst, pageCount: pageCount + 1 };
        void fetchNextPage({ cancelRefetch: false });
      }}
    />
  ) : null;

  return (
    <section
      aria-label="Words of the call"
      className={css({
        display: 'flex',
        flexDirection: 'column',
        gap: '3',
        maxWidth: '696px',
        width: 'full',
        marginInline: 'auto',
        paddingBlock: '2',
        alignItems: 'center',
      })}
    >
      {words.isPending ? <Loading>Loading the words…</Loading> : null}
      {words.isFetchNextPageError ? null : (
        <ReadProblem read={words}>The words did not load.</ReadProblem>
      )}
      {words.data !== undefined && !words.isError && lines.length === 0 && !words.hasNextPage ? (
        <Empty>
          {props.hasEnded
            ? 'There are no saved words for this call.'
            : 'Nobody has said anything yet.'}
        </Empty>
      ) : null}
      {isNewestFirst ? more : null}
      <ol
        className={css({
          display: 'grid',
          gap: '4',
          listStyleType: 'none',
          width: 'full',
          gridTemplateColumns: 'minmax(0,1fr)',
        })}
      >
        {lines.map((line) => (
          <CallLine key={line.messageID} line={line} agentName={props.agentName} />
        ))}
      </ol>
      {isNewestFirst ? null : more}
    </section>
  );
}
