import type { TasksContext } from '@heynixie/tasks/task';
import type { SessionStart } from '../types';
import { readInterruptedStart } from './read-interrupted-start';
import { readTaskState } from './read-task-state';
import { renderTaskState } from './render-task-state';

// A rebuilt session starts with no memory of the task's proposals and actions, and a rerun of an
// interrupted step cannot know which of its own the interrupted attempt got as far as. Either turn
// reads them from the stores, so no summary stands in for them.
export interface TurnTaskStateQuery {
  readonly taskID: string;
  readonly stepKey: string;
  readonly ownerName: string | null;
  readonly start: SessionStart | null;
}

export async function readTurnTaskState(
  context: Pick<TasksContext, 'log'>,
  turn: TurnTaskStateQuery,
): Promise<string | null> {
  const taskID = turn.taskID;
  const stepKey = turn.stepKey;
  const ownerName = turn.ownerName;
  const start = turn.start;

  if (start?.kind === 'rebuild') {
    const all = await readTaskState(context, { taskID, scope: { kind: 'task' } });

    return renderTaskState(all, ownerName);
  }

  const startSequence = await readInterruptedStart(context, { taskID, stepKey });

  if (startSequence === null) {
    return null;
  }

  const state = await readTaskState(context, {
    taskID,
    scope: { kind: 'step', stepKey, startSequence },
  });

  return renderTaskState(state, ownerName);
}
