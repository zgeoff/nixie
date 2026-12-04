import type { Kysely } from 'kysely';
import { sql } from 'kysely';
import type { ActionsTables } from '../types';
import { buildCancelledCheck } from './build-cancelled-check';
import { buildHeldCheck } from './build-held-check';

// The records that bar a start even after the task resumes.
const interruptingKinds = ['task.paused', 'task.closed'] as const;

// Whether a tap's key still has an attempt to open for: the action is pending, and its attempt is
// open or can start. A stop, or a pause or close of the task before the first attempt, bars the
// start, even when the task has resumed since `sinceSequence`.
export async function probeActionWantingTap(
  db: Kysely<unknown>,
  actionID: string,
  sinceSequence: number,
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

      const isInterrupted = eb.exists(
        eb
          .selectFrom('records')
          .select('records.sequence')
          .whereRef('records.thread', '=', 'actions.task_id')
          .where('records.kind', 'in', interruptingKinds)
          .where('records.sequence', '>', sinceSequence)
          .where((inner) =>
            inner.or([
              inner('actions.attempt_count', '=', 0),
              inner(sql.ref('records.sequence'), '<', sql.ref('actions.updated_sequence')),
            ]),
          ),
      );

      return eb.and([eb.or([isOpen, eb.not(isBarred)]), eb.not(isInterrupted)]);
    })
    .executeTakeFirst();

  return row !== undefined;
}
