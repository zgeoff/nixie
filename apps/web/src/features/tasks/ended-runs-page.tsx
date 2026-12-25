import { useInfiniteQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { runRead } from '../../system/act/run-read.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { LoadFailure } from './load-failure.tsx';
import { PassedList } from './passed-list.tsx';
import { RunRow } from './run-row.tsx';

const FIRST_PAGE: string | null = null;

// What every task did before: each run that ended, newest first, below the times that came late or were
// skipped.
export function EndedRunsPage(): ReactNode {
  const nixie = useNixieClient();

  const pages = useInfiniteQuery({
    queryKey: [...buildOperationKey('tasks.runs'), 'pages'],
    queryFn: (context) => {
      const input = context.pageParam === null ? {} : { cursor: context.pageParam };

      return runRead(nixie, 'tasks.runs', input);
    },
    initialPageParam: FIRST_PAGE,
    getNextPageParam: (page) => page.cursor,
  });

  const passed = pages.data?.pages[0]?.passed;

  const runs = (pages.data?.pages ?? [])
    .flatMap((page) => page.runs)
    .filter((run) => run.outcome !== 'open');

  return (
    <main className={pageStyles.page}>
      <Link className={pageStyles.link} to="/tasks">
        Tasks
      </Link>
      <h1 className={pageStyles.heading}>Past runs</h1>
      {pages.isPending ? <p className={pageStyles.muted}>Loading the runs…</p> : null}
      {pages.isError ? (
        <LoadFailure
          error={pages.error}
          onRetry={() => {
            void pages.refetch();
          }}
          sentence="The list of past runs did not load."
        />
      ) : null}
      {passed === undefined ? null : (
        <p className={pageStyles.muted}>
          {passed.length === 0
            ? 'No time came late or was skipped in the last 7 days.'
            : 'The late and skipped times are those of the last 7 days.'}
        </p>
      )}
      <PassedList passed={passed ?? []} />
      {pages.isSuccess && runs.length === 0 ? (
        <p className={pageStyles.muted}>No task run has ended.</p>
      ) : null}
      <ul aria-label="Past runs" className={pageStyles.list}>
        {runs.map((run) => (
          <RunRow isNamed={true} key={run.runID} run={run} />
        ))}
      </ul>
      {pages.hasNextPage ? (
        <button
          className={pageStyles.button}
          disabled={pages.isFetchingNextPage}
          onClick={() => {
            void pages.fetchNextPage();
          }}
          type="button"
        >
          Show earlier runs
        </button>
      ) : null}
    </main>
  );
}
