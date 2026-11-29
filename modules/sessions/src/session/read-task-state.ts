import { readTaskActionStates } from '@heynixie/actions';
import { readTaskProposals } from '@heynixie/proposals';
import type { TasksContext } from '@heynixie/tasks';
import type { TaskState } from './render-task-state';

const stateLimit = 20;

export type TaskStateScope =
  | { readonly kind: 'task' }
  | { readonly kind: 'step'; readonly stepKey: string; readonly startSequence: number };

export interface TaskStateQuery {
  readonly taskID: string;
  readonly scope: TaskStateScope;
}

export async function readTaskState(
  context: Pick<TasksContext, 'log'>,
  query: TaskStateQuery,
): Promise<TaskState> {
  const taskID = query.taskID;
  const scope = query.scope;

  const [proposals, actions] = await Promise.all([
    readTaskProposals(context.log.writer.db, {
      taskID,
      limit: stateLimit,
      ...(scope.kind === 'step' ? { afterSequence: scope.startSequence } : {}),
    }),
    readTaskActionStates(context, {
      taskID,
      limit: stateLimit,
      ...(scope.kind === 'step' ? { stepKey: scope.stepKey } : {}),
    }),
  ]);

  return { proposals, actions };
}
