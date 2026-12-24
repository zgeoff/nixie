import type { ReactNode } from 'react';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { TASK_SUBJECT_TYPE } from './constants.ts';
import { isStoppable } from './format-task-state.ts';
import { TaskLimitForm } from './task-limit-form.tsx';
import { TaskPressButton } from './task-press-button.tsx';
import { TaskStopControl } from './task-stop-control.tsx';
import type { Task } from './types.ts';

export interface TaskControlsProps {
  readonly task: Task;
  readonly shownBy: 'tasks.list' | 'tasks.read';

  // The thread whose turn an interrupt ends, where the page knows it.
  readonly threadID?: string | null;
}

// The buttons of a task that has not ended: raise its limit, pause or resume it, interrupt its turn,
// and stop it.
export function TaskControls(props: TaskControlsProps): ReactNode {
  const task = props.task;
  const threadID = props.threadID ?? null;
  const only = { type: TASK_SUBJECT_TYPE, id: task.taskID };

  if (!isStoppable(task.state)) {
    return null;
  }

  return (
    <>
      {task.state === 'limited' && task.run !== null ? (
        <TaskLimitForm run={task.run} shownBy={props.shownBy} taskID={task.taskID} />
      ) : null}
      <div className={pageStyles.actions}>
        {task.state === 'paused' ? (
          <TaskPressButton
            failure="The task did not resume."
            input={{ only }}
            key="resume"
            label="Resume"
            operation="kernel.resume"
            shown={task}
            shownBy={props.shownBy}
          />
        ) : (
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
    </>
  );
}
