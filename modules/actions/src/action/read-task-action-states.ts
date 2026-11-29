import type { TasksContext } from '@heynixie/tasks';
import type { ActionStatus, ActionsTables } from '../types';
import { buildCancelledCheck } from './build-cancelled-check';

export interface TaskActionState {
  readonly tool: string;

  // The stored status, which reads `unknown` for an outcome that nixie is still reconciling too.
  readonly status: 'pending' | 'done' | 'failed' | 'unknown' | 'cancelled';
}

export interface TaskActionStateQuery {
  readonly taskID: string;

  // only the actions that this step queued
  readonly stepKey?: string;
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
      'unknown_streak',
      buildCancelledCheck(eb).as('is_cancelled'),
    ])
    .where('task_id', '=', query.taskID)
    .$if(query.stepKey !== undefined, (builder) =>
      builder.where('step_key', '=', query.stepKey ?? ''),
    )
    .orderBy('queued_sequence')
    .execute();

  return rows.map((row) => ({
    tool: row.tool,
    status: pickActionStatus(row),
  }));
}

interface ActionStatusRow {
  readonly status: ActionStatus;
  readonly unknown_streak: number;
  readonly is_cancelled: unknown;
}

// A retry that waits after an ambiguous attempt stays pending in the projection, though the first
// attempt may have happened. It reads as unknown until an attempt settles it.
function pickActionStatus(row: ActionStatusRow): TaskActionState['status'] {
  if (row.is_cancelled === 1 || row.is_cancelled === true) {
    return 'cancelled';
  }

  return row.status === 'pending' && row.unknown_streak > 0 ? 'unknown' : row.status;
}
