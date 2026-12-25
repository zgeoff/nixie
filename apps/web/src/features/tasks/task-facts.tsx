import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { Fragment } from 'react';
import { match } from 'ts-pattern';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { formatOutsideText } from '../../system/text/format-outside-text.ts';
import { formatMeter } from './format-meter.ts';
import { formatOpenActions } from './format-open-actions.ts';
import { formatTaskState } from './format-task-state.ts';
import type { Task } from './types.ts';
import { useOpenActions } from './use-open-actions.ts';

export interface TaskFactsProps {
  readonly task: Task;

  // Whether to say how many of its actions have begun, which takes a read of its own for each task.
  readonly isSplit: boolean;
}

// How a task stands: its state, what starts it and when, whom it waits for, and what it has used.
export function TaskFacts(props: TaskFactsProps): ReactNode {
  const task = props.task;
  const run = task.run;
  const isPaused = task.state === 'paused';
  const actions = useOpenActions(task.taskID, task.openActions > 0 && (props.isSplit || isPaused));

  // A pause lets the request and the actions under way end first. Until nixie says which of the open
  // actions have begun, one may have.
  const mayStillAct = task.openActions > 0 && (actions === null || actions.begun.length > 0);
  const isPauseRequested = isPaused && (task.isAsking || mayStillAct);
  const state = isPauseRequested ? 'pause requested' : formatTaskState(task.state);

  return (
    <>
      <p className={pageStyles.muted}>
        {state} · last active <ShownTime atMs={task.lastActiveAtMs} />
        {task.isOngoing ? ' · ongoing' : null}
        {task.openActions === 0 ? null : ` · ${formatOpenActions(task.openActions, actions)}`}
      </p>
      {task.startedBy === null ? null : (
        <p className={pageStyles.muted}>
          Started by{' '}
          <Link
            className={pageStyles.link}
            params={{ taskID: task.startedBy.taskID }}
            to="/tasks/$taskID"
          >
            {task.startedBy.name}
          </Link>
        </p>
      )}
      {task.startsWhen === null ? null : (
        <p className={pageStyles.muted}>
          Starts: {task.startsWhen}
          {task.nextAtMs === null ? null : (
            <>
              {' '}
              · next at <ShownTime atMs={task.nextAtMs} />
            </>
          )}
        </p>
      )}
      {run === null ? null : (
        <p className={pageStyles.muted}>
          This run opened <ShownTime atMs={run.openedAtMs} />
          {run.startedBy?.isLate === true && run.startedBy.dueAtMs !== null ? (
            <>
              , late: it was due <ShownTime atMs={run.startedBy.dueAtMs} />
            </>
          ) : null}{' '}
          · {formatMeter('turns', run.used.turns, run.limits.turns)} ·{' '}
          {formatMeter('dollars', run.used.dollars, run.limits.dollars)}
        </p>
      )}
      {task.waitsFor.map((wait) => (
        <p className={pageStyles.muted} key={`${wait.kind}/${wait.what}/${String(wait.sinceMs)}`}>
          {match(wait.kind)
            .with('card', () => (
              <>
                Waits for you to answer:{' '}
                <Link className={pageStyles.link} to="/approvals">
                  {formatOutsideText(wait.what)}
                </Link>
              </>
            ))
            .with('answer', () => `Waits for an answer from ${wait.what}`)
            .with('trigger', () => `Waits for ${wait.what}`)
            .exhaustive()}
          {wait.sinceMs === null ? null : (
            <>
              {' '}
              since <ShownTime atMs={wait.sinceMs} />
            </>
          )}
        </p>
      ))}
      {task.waitedForBy.length === 0 ? null : (
        <p className={pageStyles.muted}>
          {task.waitedForBy.map((asker, index) => (
            <Fragment key={asker.taskID}>
              {index === 0 ? null : ', '}
              <Link
                className={pageStyles.link}
                params={{ taskID: asker.taskID }}
                to="/tasks/$taskID"
              >
                {asker.name}
              </Link>
            </Fragment>
          ))}{' '}
          {task.waitedForBy.length === 1 ? 'waits' : 'wait'} for its answer
        </p>
      )}
      {task.problem === null ? null : <p role="status">{formatOutsideText(task.problem)}</p>}
    </>
  );
}
