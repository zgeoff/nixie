import type { TasksContext } from '@heynixie/tasks/task';
import { readInterruptedStart } from './read-interrupted-start';
import { readTaskState } from './read-task-state';
import { renderTaskState } from './render-task-state';

export interface TurnTaskStateQuery {
  readonly taskID: string;
  readonly stepKey: string;
  readonly ownerName: string;
}

export async function readTurnTaskState(
  context: Pick<TasksContext, 'log'>,
  turn: TurnTaskStateQuery,
): Promise<string | null> {
  const taskID = turn.taskID;
  const stepKey = turn.stepKey;

  const startSequence = await readInterruptedStart(context, { taskID, stepKey });

  if (startSequence === null) {
    return null;
  }

  const state = await readTaskState(context, { taskID, stepKey, startSequence });

  return renderTaskState(state, turn.ownerName);
}
