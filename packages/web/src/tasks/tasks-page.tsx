import type { ContractOutputs } from '@heynixie/contract';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { pageStyles } from '../components/page-styles.ts';
import { ShownTime } from '../components/shown-time.tsx';
import { describeCallError } from '../errors/describe-call-error.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { formatTaskState, isStoppable } from './format-task-state.ts';

// The tasks the assistant started, oldest first. Their names and reports were written by the
// assistant, so they show as plain text.
export function TasksPage(): ReactNode {
  const nixie = useNixieClient();
  const [isAll, setAll] = useState(false);

  const listed = useQuery(
    nixie.queryUtils.tasks.list.queryOptions({ input: { include: isAll ? 'all' : 'running' } }),
  );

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
          The tasks did not load. {describeCallError(listed.error)}{' '}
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
        <p className={pageStyles.muted}>No task is at work.</p>
      ) : null}
      <ul aria-label="Tasks" className={pageStyles.list}>
        {tasks.map((task) => (
          <TaskRow key={task.taskID} task={task} />
        ))}
      </ul>
    </main>
  );
}

type Task = ContractOutputs['tasks']['list']['tasks'][number];

interface TaskRowProps {
  readonly task: Task;
}

function TaskRow(props: TaskRowProps): ReactNode {
  const task = props.task;
  const name = task.name ?? 'A forgotten task';
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const [isOpen, setOpen] = useState(false);

  const stop = useMutation(
    nixie.queryUtils.tasks.stop.mutationOptions({
      onSuccess: () => {
        setOpen(false);
      },
      onSettled: () =>
        Promise.all([
          queryClient.invalidateQueries({ queryKey: nixie.queryUtils.tasks.list.key() }),
          queryClient.invalidateQueries({ queryKey: nixie.queryUtils.approvals.list.key() }),
        ]),
    }),
  );

  const canStop = isStoppable(task.state);

  return (
    <li aria-label={name} className={pageStyles.row}>
      <span>{name}</span>
      <span className={pageStyles.muted}>
        Started <ShownTime atMs={task.createdAtMs} /> · {formatTaskState(task.state)}
      </span>
      {task.report === null ? null : <p>{task.report}</p>}
      {canStop && !isOpen ? (
        <button
          className={pageStyles.button}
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
            disabled={stop.isPending}
            onClick={() => {
              stop.mutate({ taskID: task.taskID });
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
      {stop.isError ? (
        <p role="alert">The task did not stop. {describeCallError(stop.error)}</p>
      ) : null}
    </li>
  );
}
