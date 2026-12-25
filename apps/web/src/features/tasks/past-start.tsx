import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { buildOperationKey, buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { LoadFailure } from './load-failure.tsx';
import { readStart } from './read-start.ts';
import { RunRow } from './run-row.tsx';

export interface PastStartProps {
  readonly taskID: string;
  readonly threadID: string;
}

// Which start of a task the page shows when it isn't the newest, and how that start ended. The cleanup
// takes a start's steps soon after it ends, so the page gives the report here.
export function PastStart(props: PastStartProps): ReactNode {
  const taskID = props.taskID;
  const threadID = props.threadID;
  const nixie = useNixieClient();

  const read = useQuery({
    queryKey: [...buildOperationKey('tasks.runs'), 'start', taskID, threadID],
    queryFn: () => readStart(nixie, { taskID, threadID }),
  });

  const turns = useQuery(buildOperationQuery(nixie, 'agent.turns', { threadID, sinceMs: 0 }));
  const start = read.data ?? null;

  return (
    <section aria-label="The start you are reading" className={pageStyles.stack}>
      <p>
        You are reading{' '}
        {start === null ? (
          'an earlier start'
        ) : (
          <>
            the start that opened <ShownTime atMs={start.openedAtMs} />
          </>
        )}
        .{' '}
        <Link className={pageStyles.link} params={{ taskID }} to="/tasks/$taskID">
          Go to the newest
        </Link>
      </p>
      {read.isError ? (
        <LoadFailure
          error={read.error}
          onRetry={() => {
            void read.refetch();
          }}
          sentence="How it ended did not load."
        />
      ) : null}
      {start !== null && turns.data?.length === 0 ? (
        <p className={pageStyles.muted}>
          Its steps were cleaned up after it ended.
          {start.report === null ? ' It left no report.' : ' Its report is still here.'}
        </p>
      ) : null}
      {start === null ? null : (
        <ul className={pageStyles.list}>
          <RunRow isNamed={false} run={start} />
        </ul>
      )}
    </section>
  );
}
