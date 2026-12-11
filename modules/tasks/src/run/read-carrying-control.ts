import type { Kysely } from 'kysely';
import type { TasksTables } from '../types';
import { toRunEndCause } from './run-end-cause';
import type { TaskRun } from './types';

const carriedCauses = new Set(['limit', 'stopped', 'failed']);

export interface CarryingRead {
  readonly taskID: string;
  readonly newest: TaskRun | null;

  // A started task's task run that reported in the step that reached its limit holds the task
  // there, so a raise continues it. A definition's fire that reported is done, and its next fire
  // opens fresh.
  readonly isReportCarried: boolean;
}

// The newest raise or restart that is newer than the end of the newest task run, when that task run
// ended with a cause that a raise or a restart continues.
export async function readCarryingControl(
  db: Kysely<unknown>,
  read: CarryingRead,
): Promise<{ readonly kind: 'raise' | 'restart'; readonly sequence: number } | null> {
  const ended = read.newest?.ended ?? null;

  if (ended === null) {
    return null;
  }

  const cause = toRunEndCause(ended.record.cause);
  const isReported = read.isReportCarried && cause === 'reported';

  if (!carriedCauses.has(cause) && !isReported) {
    return null;
  }

  const controls = await db
    .$extendTables<TasksTables>()
    .selectFrom('records')
    .select(['sequence', 'kind'])
    .where('thread', '=', read.taskID)
    .where('kind', 'in', ['task.limits_raised', 'task.restarted'])
    .where('sequence', '>', ended.sequence)
    .orderBy('sequence', 'desc')
    .execute();

  const [control] = controls;

  // a reported task run continues only past the raise of its limit hold, and a restart after that
  // raise keeps it
  const isRaised = controls.some((row) => row.kind === 'task.limits_raised');

  if (control === undefined || (isReported && !isRaised)) {
    return null;
  }

  return {
    kind: control.kind === 'task.limits_raised' ? 'raise' : 'restart',
    sequence: control.sequence,
  };
}
