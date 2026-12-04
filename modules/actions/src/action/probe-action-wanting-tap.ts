import type { Kysely } from 'kysely';
import type { ActionsTables } from '../types';
import { buildCancelledCheck } from './build-cancelled-check';
import { buildHeldCheck } from './build-held-check';

// Whether a tap's key still has an attempt to open for: the action is pending and its attempt is open
// or can start. A stop, or a pause or close of the task before the first attempt, bars the start, and
// the end of an open attempt drops its key.
export async function probeActionWantingTap(
  db: Kysely<unknown>,
  actionID: string,
): Promise<boolean> {
  const row = await db
    .$extendTables<ActionsTables>()
    .selectFrom('actions')
    .innerJoin('tasks', 'tasks.task_id', 'actions.task_id')
    .select('actions.action_id')
    .where('actions.action_id', '=', actionID)
    .where('actions.status', '=', 'pending')
    .where((eb) => {
      const isOpen = eb('actions.attempt_open', '=', 1);
      const isBarred = eb.or([buildCancelledCheck(eb), buildHeldCheck(eb)]);

      return eb.or([isOpen, eb.not(isBarred)]);
    })
    .executeTakeFirst();

  return row !== undefined;
}
