import type { TasksContext } from '@heynixie/tasks';
import type { ActionsTables } from '../types';
import { buildCancelledCheck } from './build-cancelled-check';

export interface TaskActionState {
  readonly actionID: string;
  readonly tool: string;

  // The stored status, which reads `unknown` for an outcome that nixie is still reconciling too.
  readonly status: 'pending' | 'done' | 'failed' | 'unknown' | 'cancelled';
}

export interface TaskActionStateQuery {
  readonly taskID: string;

  // only the actions that this step queued
  readonly stepKey?: string;

  // the newest actions to read
  readonly limit: number;
}

// The status of each action of a task, oldest first, as the queue holds it, with no outcome text.
export async function readTaskActionStates(
  context: Pick<TasksContext, 'log'>,
  query: TaskActionStateQuery,
): Promise<readonly TaskActionState[]> {
  const rows = await context.log.writer.db
    .$extendTables<ActionsTables>()
    .selectFrom('actions')
    .select((eb) => [
      'action_id',
      'tool',
      'status',
      'queued_sequence',
      buildCancelledCheck(eb).as('is_cancelled'),
    ])
    .where('task_id', '=', query.taskID)
    .$if(query.stepKey !== undefined, (builder) =>
      builder.where('step_key', '=', query.stepKey ?? ''),
    )
    .orderBy('queued_sequence', 'desc')
    .limit(query.limit)
    .execute();

  return rows.toReversed().map((row) => ({
    actionID: row.action_id,
    tool: row.tool,
    status: row.is_cancelled === 1 || row.is_cancelled === true ? 'cancelled' : row.status,
  }));
}
