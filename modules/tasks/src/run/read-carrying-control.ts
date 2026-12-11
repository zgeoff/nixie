import type { Kysely } from 'kysely';
import type { TasksTables } from '../types';
import { toRunEndCause } from './run-end-cause';
import type { TaskRun } from './types';

const carriedCauses = new Set(['limit', 'stopped', 'failed']);

// The newest raise or restart that is newer than the end of the newest task run, when that task run
// ended with a cause that a raise or a restart continues. A task run that reported in the step that
// reached its limit holds the task there too, so a raise continues it as it does a limit end.
export async function readCarryingControl(
  db: Kysely<unknown>,
  taskID: string,
  newest: TaskRun | null,
): Promise<{ readonly kind: 'raise' | 'restart'; readonly sequence: number } | null> {
  const ended = newest?.ended ?? null;

  if (ended === null) {
    return null;
  }

  const cause = toRunEndCause(ended.record.cause);

  if (!carriedCauses.has(cause) && cause !== 'reported') {
    return null;
  }

  const control = await db
    .$extendTables<TasksTables>()
    .selectFrom('records')
    .select(['sequence', 'kind'])
    .where('thread', '=', taskID)
    .where('kind', 'in', ['task.limits_raised', 'task.restarted'])
    .where('sequence', '>', ended.sequence)
    .orderBy('sequence', 'desc')
    .limit(1)
    .executeTakeFirst();

  if (control === undefined) {
    return null;
  }

  const kind = control.kind === 'task.limits_raised' ? 'raise' : 'restart';

  return cause === 'reported' && kind === 'restart' ? null : { kind, sequence: control.sequence };
}
