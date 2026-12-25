import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey, buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { runRead } from '../../system/act/run-read.ts';
import { describeCallError } from '../../system/errors/describe-call-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { PassedList } from './passed-list.tsx';
import { RunRow } from './run-row.tsx';

const OUTCOMES = ['done', 'failed', 'stopped'] as const;
const FIRST_PAGE: string | null = null;

type Outcome = (typeof OUTCOMES)[number];

// What every task did before: each run that ended, newest first, below the times that came late or were
// skipped.
export function EndedRunsPage(): ReactNode {
  const nixie = useNixieClient();
  const [taskID, setTaskID] = useState('');
  const [outcome, setOutcome] = useState<Outcome | ''>('');
  const tasks = useQuery(buildOperationQuery(nixie, 'tasks.list', { include: 'all' }));

  const filter = {
    ...(taskID === '' ? {} : { taskID }),
    ...(outcome === '' ? {} : { outcome }),
  };

  const pages = useInfiniteQuery({
    queryKey: [...buildOperationKey('tasks.runs'), 'pages', filter],
    queryFn: (context) =>
      runRead(nixie, 'tasks.runs', {
        ...filter,
        ...(context.pageParam === null ? {} : { cursor: context.pageParam }),
      }),
    initialPageParam: FIRST_PAGE,
    getNextPageParam: (page) => page.cursor,
  });

  const runs = (pages.data?.pages ?? [])
    .flatMap((page) => page.runs)
    .filter((run) => run.outcome !== 'open');

  return (
    <main className={pageStyles.page}>
      <Link className={pageStyles.link} to="/tasks">
        Tasks
      </Link>
      <h1 className={pageStyles.heading}>Past runs</h1>
      <div className={pageStyles.form}>
        <label>
          Task{' '}
          <select
            onChange={(event) => {
              setTaskID(event.target.value);
            }}
            value={taskID}
          >
            <option value="">Every task</option>
            {(tasks.data?.tasks ?? []).map((task) => (
              <option key={task.taskID} value={task.taskID}>
                {task.name ?? 'A forgotten task'}
              </option>
            ))}
          </select>
        </label>
        <label>
          Outcome{' '}
          <select
            onChange={(event) => {
              setOutcome(OUTCOMES.find((one) => one === event.target.value) ?? '');
            }}
            value={outcome}
          >
            <option value="">Any outcome</option>
            {OUTCOMES.map((one) => (
              <option key={one} value={one}>
                {one}
              </option>
            ))}
          </select>
        </label>
      </div>
      {pages.isPending ? <p className={pageStyles.muted}>Loading the runs…</p> : null}
      {pages.isError ? (
        <p role="alert">
          The runs did not load. {describeCallError(pages.error)}{' '}
          <button
            className={pageStyles.button}
            onClick={() => {
              void pages.refetch();
            }}
            type="button"
          >
            Load them again
          </button>
        </p>
      ) : null}
      <PassedList passed={pages.data?.pages[0]?.passed ?? []} />
      {pages.isSuccess && runs.length === 0 ? (
        <p className={pageStyles.muted}>No run has ended this way.</p>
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
