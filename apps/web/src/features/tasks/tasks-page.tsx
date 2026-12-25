import type { OutputOf } from '@heynixie/contract';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey, buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { formatOutsideText } from '../../system/text/format-outside-text.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { formatTaskState, isStoppable } from './format-task-state.ts';

// The tasks the assistant started, oldest first. Their names and reports were written by the
// assistant, so they show as plain text.
export function TasksPage(): ReactNode {
  const nixie = useNixieClient();
  const [isAll, setAll] = useState(false);
  const include = isAll ? 'all' : 'open';
  const listed = useQuery(buildOperationQuery(nixie, 'tasks.list', { include }));
  const tasks = listed.data?.tasks ?? [];

  return (
    <main className={pageStyles.page}>
      <h1 className={pageStyles.heading}>Tasks</h1>
      <label className={pageStyles.check}>
        <input
          checked={isAll}
          onChange={(event) => {
            setAll(event.target.checked);
          }}
          type="checkbox"
        />
        Show tasks that ended
      </label>
      {listed.isPending ? <p className={pageStyles.muted}>Loading the tasks…</p> : null}
      {listed.isError ? (
        <p role="alert">
          The tasks did not load. {describeRequestError(listed.error)}{' '}
          <button
            className={pageStyles.button}
            onClick={() => {
              void listed.refetch();
            }}
            type="button"
          >
            Load them again
          </button>
        </p>
      ) : null}
      {listed.isSuccess && tasks.length === 0 ? (
        <p className={pageStyles.muted}>No task is open.</p>
      ) : null}
      <ul aria-label="Tasks" className={pageStyles.list}>
        {tasks.map((task) => (
          <TaskRow key={task.taskID} task={task} />
        ))}
      </ul>
    </main>
  );
}

type Task = OutputOf<'tasks.list'>['tasks'][number];

interface TaskRowProps {
  readonly task: Task;
}

function TaskRow(props: TaskRowProps): ReactNode {
  const task = props.task;
  const name = task.name ?? 'A forgotten task';
  const press = usePress('tasks.stop', task);
  const queryClient = useQueryClient();
  const isCatchingUp = useCatchingUp('tasks.list');
  const [isOpen, setOpen] = useState(false);

  const stop = useMutation({
    mutationFn: () => runOperation(press, { taskID: task.taskID }),
    onSuccess: () => {
      setOpen(false);
    },
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: buildOperationKey('tasks.list') }),
        queryClient.invalidateQueries({ queryKey: buildOperationKey('kernel.questions') }),
      ]),
  });

  const canStop = isStoppable(task.state);

  return (
    <li aria-label={name} className={pageStyles.row}>
      <span>{name}</span>
      <span className={pageStyles.muted}>
        Created <ShownTime atMs={task.createdAtMs} /> · {formatTaskState(task.state)}
        {task.nextAtMs === null ? null : (
          <>
            {' '}
            · next at <ShownTime atMs={task.nextAtMs} />
          </>
        )}
      </span>
      {task.problem === null ? null : <p>{formatOutsideText(task.problem)}</p>}
      {task.report === null ? null : <p>{formatOutsideText(task.report)}</p>}
      {canStop && !isOpen ? (
        <button
          className={pageStyles.button}
          disabled={isCatchingUp}
          onClick={() => {
            setOpen(true);
          }}
          type="button"
        >
          Stop
        </button>
      ) : null}
      {canStop && isOpen ? (
        <div aria-label="Stop this task" className={pageStyles.confirmation} role="group">
          <span>Stop this task? Its calls that wait for your approval go too.</span>
          <button
            disabled={isCatchingUp || stop.isPending}
            onClick={() => {
              stop.mutate();
            }}
            type="button"
          >
            Stop the task
          </button>
          <button
            disabled={stop.isPending}
            onClick={() => {
              setOpen(false);

              stop.reset();
            }}
            type="button"
          >
            Keep it going
          </button>
        </div>
      ) : null}
      <PressWait press={press} />
      {stop.isError ? (
        <p role="alert">{describePressError('The task did not stop.', stop.error)}</p>
      ) : null}
    </li>
  );
}
