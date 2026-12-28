import { useInfiniteQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationKey } from '../../../system/act/build-operation-query.ts';
import { runRead } from '../../../system/act/run-read.ts';
import { describeRequestError } from '../../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../../system/shell/page-styles.ts';
import { useNixieClient } from '../../../system/utils/use-nixie-client.ts';
import { formatThreadState } from './format-thread-state.ts';
import { formatThreadSubject } from './format-thread-subject.ts';
import { StartThreadForm } from './start-thread-form.tsx';
import { ThreadLink } from './thread-link.tsx';
import type { ThreadSummary } from './types.ts';

const FIRST_PAGE: string | null = null;

// Every thread you can open, the newest change first.
export function ThreadsPage(): ReactNode {
  const nixie = useNixieClient();

  const threads = useInfiniteQuery({
    queryKey: [...buildOperationKey('conversation.find'), 'list'],
    queryFn: (context) => {
      const input = context.pageParam === null ? {} : { cursor: context.pageParam };

      return runRead(nixie, 'conversation.find', input);
    },
    initialPageParam: FIRST_PAGE,
    getNextPageParam: (page) => page.next,
  });

  const summaries = (threads.data?.pages ?? []).flatMap((page) => page.items);

  return (
    <main className={pageStyles.page}>
      <h1 className={pageStyles.heading}>Threads</h1>
      <StartThreadForm />
      {threads.isPending ? <p className={pageStyles.muted}>Loading the threads…</p> : null}
      {threads.isError ? (
        <p role="alert">
          The threads did not load. {describeRequestError(threads.error)}{' '}
          <button
            className={pageStyles.button}
            onClick={() => {
              void threads.refetch();
            }}
            type="button"
          >
            Load them again
          </button>
        </p>
      ) : null}
      {threads.isSuccess && summaries.length === 0 ? (
        <p className={pageStyles.muted}>No threads yet.</p>
      ) : null}
      <ul aria-label="Threads" className={pageStyles.list}>
        {summaries.map((summary) => (
          <ThreadRow key={summary.threadID} summary={summary} />
        ))}
      </ul>
      {threads.hasNextPage ? (
        <button
          className={pageStyles.button}
          disabled={threads.isFetchingNextPage}
          onClick={() => {
            void threads.fetchNextPage();
          }}
          type="button"
        >
          Show more threads
        </button>
      ) : null}
    </main>
  );
}

interface ThreadRowProps {
  readonly summary: ThreadSummary;
}

function ThreadRow(props: ThreadRowProps): ReactNode {
  const summary = props.summary;
  const state = formatThreadState(summary.state, false);

  return (
    <li className={pageStyles.row}>
      <ThreadLink isMain={summary.isMain === true} threadID={summary.threadID}>
        {formatThreadSubject(summary.subject)}
      </ThreadLink>
      {state === null ? null : <span className={pageStyles.muted}>{state}</span>}
    </li>
  );
}
