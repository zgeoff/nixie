import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { formatOutsideText } from '../../system/text/format-outside-text.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { TASK_SUBJECT_TYPE } from './constants.ts';
import { LoadFailure } from './load-failure.tsx';
import type { OpenActions } from './pick-open-actions.ts';
import { pickOpenActions } from './pick-open-actions.ts';
import { TaskPressButton } from './task-press-button.tsx';
import type { Task } from './types.ts';

export interface TaskStopControlProps {
  readonly task: Pick<Task, 'taskID' | 'startsOn'>;

  // the read that showed the task, and what it showed
  readonly shownBy: 'tasks.list' | 'tasks.read';
}

// Stops a task on a second press, once you have read what the stop cancels and what it lets finish.
export function TaskStopControl(props: TaskStopControlProps): ReactNode {
  const task = props.task;
  const nixie = useNixieClient();
  const [isOpen, setOpen] = useState(false);

  const activity = useQuery({
    ...buildOperationQuery(nixie, 'kernel.activity', {
      about: { type: TASK_SUBJECT_TYPE, id: task.taskID },
      state: 'open',
    }),
    enabled: isOpen,
  });

  if (!isOpen) {
    return (
      <button
        className={pageStyles.button}
        onClick={() => {
          setOpen(true);
        }}
        type="button"
      >
        Stop
      </button>
    );
  }

  return (
    <div aria-label="Stop this task" className={pageStyles.confirmation} role="group">
      <span>
        Stop this task?
        {task.startsOn === null ? null : ' Nothing starts it again.'}
      </span>
      {activity.isPending ? <span>Looking for what it has under way…</span> : null}
      {activity.isError ? (
        <LoadFailure
          error={activity.error}
          onRetry={() => {
            void activity.refetch();
          }}
          sentence="What it has under way did not load."
        />
      ) : null}
      {activity.isSuccess ? (
        <>
          <OpenActionList actions={pickOpenActions(activity.data.records)} />
          <TaskPressButton
            failure="The task did not stop."
            input={{ taskID: task.taskID }}
            label="Stop the task"
            onDone={() => {
              setOpen(false);
            }}
            operation="tasks.stop"
            shown={task}
            shownBy={props.shownBy}
          />
        </>
      ) : null}
      <button
        onClick={() => {
          setOpen(false);
        }}
        type="button"
      >
        Keep it going
      </button>
    </div>
  );
}

interface OpenActionListProps {
  readonly actions: OpenActions;
}

function OpenActionList(props: OpenActionListProps): ReactNode {
  const queued = props.actions.queued;
  const begun = props.actions.begun;

  if (queued.length === 0 && begun.length === 0) {
    return <span>It has nothing under way.</span>;
  }

  return (
    <>
      {queued.length === 0 ? null : <ActionList lead="This cancels:" records={queued} />}
      {begun.length === 0 ? null : <ActionList lead="These run to their end:" records={begun} />}
    </>
  );
}

interface ActionListProps {
  readonly lead: string;
  readonly records: OpenActions['queued'];
}

function ActionList(props: ActionListProps): ReactNode {
  return (
    <div>
      <span>{props.lead}</span>
      <ul aria-label={props.lead}>
        {props.records.map((record) => (
          <li key={record.id}>{formatOutsideText(record.summary?.sentence ?? record.operation)}</li>
        ))}
      </ul>
    </div>
  );
}
