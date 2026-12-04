import type { Kysely } from 'kysely';
import type { ActionsTables } from '../types';

// Whether the action is still queued with no attempt open, so a secret that only its next attempt
// uses is still wanted. A stop that cancels it, an outcome and an attempt in flight all end the wait.
export async function probeActionAwaitingAttempt(
  db: Kysely<unknown>,
  actionID: string,
): Promise<boolean> {
  const row = await db
    .$extendTables<ActionsTables>()
    .selectFrom('actions')
    .select('action_id')
    .where('action_id', '=', actionID)
    .where('status', '=', 'pending')
    .where('attempt_open', '=', 0)
    .where('cancelled_sequence', 'is', null)
    .executeTakeFirst();

  return row !== undefined;
}
