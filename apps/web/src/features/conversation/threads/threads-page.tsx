import { useInfiniteQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationKey } from '../../../system/act/build-operation-query.ts';
import { runRead } from '../../../system/act/run-read.ts';
import { describeRequestError } from '../../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../../system/shell/page-styles.ts';
import { CONVERSATION_THREAD_ID } from '../../../system/timeline/constants.ts';
import { useNixieClient } from '../../../system/utils/use-nixie-client.ts';
import { formatThreadState } from './format-thread-state.ts';
import { formatThreadSubject } from './format-thread-subject.ts';
import { StartThreadForm } from './start-thread-form.tsx';
import { ThreadLink } from './thread-link.tsx';
import type { ThreadSummary } from './types.ts';

const FIRST_PAGE: string | null = null;

// Every thread you can open: the original conversation, then the others, the newest change first.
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

  // The original conversation has a row of its own below, so the list shows it once even if nixie finds
  // it too.
  const others = (threads.data?.pages ?? [])
    .flatMap((page) => page.items)
    .filter((summary) => summary.threadID !== CONVERSATION_THREAD_ID);

  return (
    <main className={pageStyles.page}>
      <h1 className={pageStyles.heading}>Threads</h1>
      <StartThreadForm />
      {threads.isError ? (
        <p role="alert">
          The other threads did not load. {describeRequestError(threads.error)}{' '}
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
      <ul aria-label="Threads" className={pageStyles.list}>
        <li className={pageStyles.row}>
          <ThreadLink threadID={CONVERSATION_THREAD_ID}>Conversation</ThreadLink>
        </li>
        {others.map((summary) => (
          <ThreadRow key={summary.threadID} summary={summary} />
        ))}
      </ul>
      {threads.isPending ? <p className={pageStyles.muted}>Loading the other threads…</p> : null}
      {threads.isSuccess && others.length === 0 && !threads.hasNextPage ? (
        <p className={pageStyles.muted}>No other threads yet.</p>
      ) : null}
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
      <ThreadLink threadID={summary.threadID}>{formatThreadSubject(summary.subject)}</ThreadLink>
      {state === null ? null : <span className={pageStyles.muted}>{state}</span>}
    </li>
  );
}
