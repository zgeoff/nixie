import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { isStoppable } from './format-task-state.ts';
import { TaskPressButton } from './task-press-button.tsx';
import type { WholeTask } from './types.ts';

export interface TaskCardProps {
  readonly task: WholeTask;
}

// What became of the card for all that the task may do: a change that waits for your yes, or your no,
// which you may take back.
export function TaskCard(props: TaskCardProps): ReactNode {
  const task = props.task;
  const [isAsked, setAsked] = useState(false);

  if (!isStoppable(task.state)) {
    return null;
  }

  if (task.waitingChange !== null) {
    return (
      <p className={pageStyles.muted}>
        A change <ApprovalsLink>waits for your yes</ApprovalsLink>: {task.waitingChange.join(', ')}.
        The task goes on as it is until then.
      </p>
    );
  }

  if (task.card !== 'no') {
    return null;
  }

  if (isAsked) {
    return (
      <p role="status">
        The card <ApprovalsLink>waits for your yes</ApprovalsLink>.
      </p>
    );
  }

  return (
    <>
      <p className={pageStyles.muted}>
        You didn't let this task work without asking, so it asks you each time.
      </p>
      <div className={pageStyles.actions}>
        <TaskPressButton
          failure="The card did not open."
          input={{ taskID: task.taskID }}
          label="Show me the card again"
          onDone={() => {
            setAsked(true);
          }}
          operation="tasks.ask-again"
          shown={task}
          shownBy="tasks.read"
        />
      </div>
    </>
  );
}

interface ApprovalsLinkProps {
  readonly children: string;
}

function ApprovalsLink(props: ApprovalsLinkProps): ReactNode {
  return (
    <Link className={pageStyles.link} to="/approvals">
      {props.children}
    </Link>
  );
}
