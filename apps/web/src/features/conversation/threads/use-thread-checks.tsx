import { useInfiniteQuery, useQueries } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useEffect } from 'react';
import invariant from 'tiny-invariant';
import { ActionFailureError } from '../../../system/act/action-failure-error.ts';
import { buildOperationKey } from '../../../system/act/build-operation-query.ts';
import { readRefusalKind } from '../../../system/act/read-refusal-kind.ts';
import { runRead } from '../../../system/act/run-read.ts';
import { pageStyles } from '../../../system/shell/page-styles.ts';
import { useNixieClient } from '../../../system/utils/use-nixie-client.ts';
import { formatThreadState } from './format-thread-state.ts';
import { formatThreadSubject } from './format-thread-subject.ts';
import { ThreadLink } from './thread-link.tsx';
import type { ThreadHistoryPage, ThreadSummary } from './types.ts';

export interface ThreadChecks {
  // the status of each check that the message asked for, as a line of the message list
  readonly renderAfter: (messageID: string) => ReactNode;

  // the approval cards that the checks still going wait on
  readonly questionIDs: readonly string[];
  readonly isFailed: boolean;
  readonly retry: () => void;
}

const FIRST_PAGE: string | null = null;

// The checks started from a thread. Only your screen shows these lines: they are no messages.
export function useThreadChecks(threadID: string): ThreadChecks {
  const nixie = useNixieClient();

  const checks = useInfiniteQuery({
    queryKey: [...buildOperationKey('conversation.find'), 'origin', threadID],
    queryFn: (context) =>
      runRead(nixie, 'conversation.find', {
        originThreadID: threadID,
        ...(context.pageParam === null ? {} : { cursor: context.pageParam }),
      }),
    initialPageParam: FIRST_PAGE,
    getNextPageParam: (page) => page.next,
  });

  // An old request can have its check on any page.
  const isMoreWanted = checks.hasNextPage && !checks.isFetching && !checks.isError;
  const fetchNextPage = checks.fetchNextPage;

  useEffect(() => {
    if (isMoreWanted) {
      void fetchNextPage();
    }
  }, [isMoreWanted, fetchNextPage]);

  const summaries = (checks.data?.pages ?? []).flatMap((page) => page.items);

  // Only the history of a check names its cards, so the page reads that of each check still going.
  const going = summaries.filter(
    (summary) => summary.state === 'active' || summary.state === 'waiting',
  );

  const histories = useQueries({
    queries: going.map((check) => ({
      queryKey: [...buildOperationKey('conversation.history'), 'approvals', check.threadID],
      queryFn: async (): Promise<ThreadHistoryPage> => {
        const read = await runRead(nixie, 'conversation.history', { threadID: check.threadID });

        invariant('items' in read, 'a read that names no message answers a page');

        return read;
      },
    })),
  });

  // A check forgotten since it was found has no cards, so its history has none to miss.
  const failed = [checks, ...histories].filter(
    (read) =>
      read.error !== null &&
      !isOutOfReach(read.error) &&
      readRefusalKind(read.error) !== 'not-found',
  );

  return {
    renderAfter: (messageID) =>
      summaries
        .filter((summary) => summary.origin?.messageID === messageID)
        .map((summary) => <CheckLine check={summary} key={summary.threadID} />),
    questionIDs: histories.flatMap((history) => history.data?.questionIDs ?? []),
    isFailed: failed.length > 0,
    retry: () => {
      for (const read of failed) {
        void read.refetch();
      }
    },
  };
}

// A session that may not find threads has no statuses to miss.
function isOutOfReach(error: Error): boolean {
  return error instanceof ActionFailureError && error.result.kind === 'unreachable';
}

interface CheckLineProps {
  readonly check: ThreadSummary;
}

function CheckLine(props: CheckLineProps): ReactNode {
  const check = props.check;
  const state = formatThreadState(check.state, false);

  return (
    <li className={pageStyles.muted}>
      {formatThreadSubject(check.subject)}
      {state === null ? '' : ` · ${state}`}{' '}
      <ThreadLink messageID={check.messageID} threadID={check.threadID}>
        {check.messageID === undefined ? 'Open' : 'Open the answer'}
      </ThreadLink>
    </li>
  );
}
