import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { match } from 'ts-pattern';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { formatOutsideText } from '../../system/text/format-outside-text.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { formatMeter } from './format-meter.ts';
import type { TaskRun } from './types.ts';

export interface RunRowProps {
  readonly run: TaskRun;

  // left out on the page of the task itself
  readonly isNamed: boolean;
}

// One run of a task: how it ended, what it used, what started it, and what it reported.
export function RunRow(props: RunRowProps): ReactNode {
  const run = props.run;
  const startedBy = run.startedBy;

  return (
    <li className={pageStyles.row}>
      <span>
        {props.isNamed ? (
          <>
            <Link
              className={pageStyles.link}
              params={{ taskID: run.taskID }}
              search={{ thread: run.threadID }}
              to="/tasks/$taskID"
            >
              {run.name}
            </Link>
            {' · '}
          </>
        ) : null}
        {match(run.outcome)
          .with('open', () => 'open now')
          .with('done', () => 'done')
          .with('failed', () => 'failed')
          .with('stopped', () => 'stopped')
          .exhaustive()}{' '}
        · {formatMeter('turns', run.turns, null)} · {formatMeter('dollars', run.dollars, null)}
      </span>
      <span className={pageStyles.muted}>
        Opened <ShownTime atMs={run.openedAtMs} />
        {run.endedAtMs === null ? null : (
          <>
            , ended <ShownTime atMs={run.endedAtMs} />
          </>
        )}
        {startedBy === null || startedBy.dueAtMs === null ? null : (
          <>
            {' '}
            · due <ShownTime atMs={startedBy.dueAtMs} />
            {startedBy.isLate ? ', which came late' : null}
          </>
        )}
      </span>
      {run.failure === null ? null : <p>{formatOutsideText(run.failure)}</p>}
      {run.report === null ? null : (
        <RunReport isCut={run.isReportCut} runID={run.runID} start={run.report} />
      )}
    </li>
  );
}

interface RunReportProps {
  readonly runID: string;

  // the first line
  readonly start: string;
  readonly isCut: boolean;
}

const words = css({ whiteSpace: 'pre-wrap' });

function RunReport(props: RunReportProps): ReactNode {
  const nixie = useNixieClient();
  const [isOpen, setOpen] = useState(false);

  const whole = useQuery({
    ...buildOperationQuery(nixie, 'tasks.runs', { runID: props.runID }),
    enabled: isOpen,
  });

  const report = whole.data?.runs[0]?.report ?? props.start;
  const shown = isOpen ? report : props.start;

  return (
    <>
      <p className={words}>{formatOutsideText(shown)}</p>
      {props.isCut && !isOpen ? (
        <button
          className={pageStyles.button}
          onClick={() => {
            setOpen(true);
          }}
          type="button"
        >
          Show the whole report
        </button>
      ) : null}
      {isOpen && whole.isError ? <p role="alert">The whole report did not load.</p> : null}
    </>
  );
}
