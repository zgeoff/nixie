import { readTaskActionStates } from '@heynixie/actions';
import { readTaskProposals } from '@heynixie/proposals';
import type { TasksContext } from '@heynixie/tasks/task';
import type { TaskState } from './render-task-state';

export interface TaskStateQuery {
  readonly taskID: string;
  readonly stepKey: string;
  readonly startSequence: number;
}

export async function readTaskState(
  context: Pick<TasksContext, 'log'>,
  query: TaskStateQuery,
): Promise<TaskState> {
  const [proposals, actions] = await Promise.all([
    readTaskProposals(context.log.writer.db, {
      taskID: query.taskID,
      afterSequence: query.startSequence,
    }),
    readTaskActionStates(context, { taskID: query.taskID, stepKey: query.stepKey }),
  ]);

  return { proposals, actions };
}
