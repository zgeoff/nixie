import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { formatOutsideText } from '../../system/text/format-outside-text.ts';
import { TaskControls } from './task-controls.tsx';
import { TaskFacts } from './task-facts.tsx';
import type { Task } from './types.ts';

export interface TaskRowProps {
  readonly task: Task;
}

const about = css({ lineClamp: '2' });

// One task in the list. Its name, its brief and its report were written by the assistant, so they show
// as plain text.
export function TaskRow(props: TaskRowProps): ReactNode {
  const task = props.task;
  const name = task.name ?? 'Task name unavailable';

  return (
    <li aria-label={name} className={pageStyles.row}>
      <Link className={pageStyles.link} params={{ taskID: task.taskID }} to="/tasks/$taskID">
        {name}
      </Link>
      {task.about === null ? null : <p className={about}>{task.about}</p>}
      <TaskFacts isSplit={false} task={task} />
      {task.report === null ? null : (
        <p className={about}>Last report: {formatOutsideText(task.report)}</p>
      )}
      <TaskControls shownBy="tasks.list" task={task} threadID={task.run?.threadID ?? null} />
    </li>
  );
}
