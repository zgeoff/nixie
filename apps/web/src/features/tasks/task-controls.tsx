import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { pickPause } from '../../system/shell/pick-pause.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { TASK_SUBJECT_TYPE } from './constants.ts';
import { isStoppable } from './format-task-state.ts';
import { TaskPressButton } from './task-press-button.tsx';
import { TaskStopControl } from './task-stop-control.tsx';
import type { Task } from './types.ts';

export interface TaskControlsProps {
  readonly task: Task;
  readonly shownBy: 'tasks.list' | 'tasks.read';

  // The thread whose turn an interrupt ends, where the page knows it.
  readonly threadID?: string | null;
}

// The buttons of a task that has not ended: pause or resume it, interrupt its turn, and stop it.
export function TaskControls(props: TaskControlsProps): ReactNode {
  const task = props.task;
  const nixie = useNixieClient();
  const threadID = props.threadID ?? null;
  const only = { type: TASK_SUBJECT_TYPE, id: task.taskID };

  // A pause of all of nixie lets one task through. A restore lets none, until you resume all of nixie.
  const status = useQuery({
    ...buildOperationQuery(nixie, 'kernel.status', {}),
    enabled: task.isPausedByNixie,
  });

  const isLetThroughOffered =
    task.isPausedByNixie && pickPause(status.data?.holds ?? [])?.by === 'you';

  if (!isStoppable(task.state)) {
    return null;
  }

  return (
    <div className={pageStyles.actions}>
      {task.state === 'paused' || isLetThroughOffered ? (
        <TaskPressButton
          failure="The task did not resume."
          input={{ only }}
          key="resume"
          label="Resume"
          operation="kernel.resume"
          shown={task}
          shownBy={props.shownBy}
        />
      ) : null}
      {task.state === 'paused' ? null : (
        <TaskPressButton
          failure="The task did not pause."
          input={{ only }}
          key="pause"
          label="Pause"
          operation="kernel.pause"
          shown={task}
          shownBy={props.shownBy}
        />
      )}
      {task.state === 'running' && threadID !== null ? (
        <TaskPressButton
          failure="The turn was not interrupted."
          input={{ threadID }}
          label="Interrupt"
          operation="agent.interrupt"
          shown={task}
          shownBy={props.shownBy}
        />
      ) : null}
      <TaskStopControl shownBy={props.shownBy} task={task} />
    </div>
  );
}
