import { writeRecordsInTransaction } from '@heynixie/log/records';
import type { Transaction } from 'kysely';
import type { ActionsTables } from '../types';
import { buildCancelledCheck } from './build-cancelled-check';
import type { ApprovedActionContext } from './create-approved-action';

// Releases an action that waits for its owner's fresh tap, so the next claim attempts it. Returns
// false for an action that waits for no tap. The tap itself, and the key it opens, never reach a
// record.
export async function writeTapAnswer(
  tx: Transaction<unknown>,
  context: ApprovedActionContext,
  actionID: string,
): Promise<boolean> {
  const action = await tx
    .$extendTables<ActionsTables>()
    .selectFrom('actions')
    .select('task_id')
    .where('action_id', '=', actionID)
    .where('is_tap_held', '=', 1)
    .where((eb) => eb.not(buildCancelledCheck(eb)))
    .executeTakeFirst();

  if (action === undefined) {
    return false;
  }

  await writeRecordsInTransaction(tx, context.log, [
    {
      kind: 'action.tap_answered',
      definitions: context.definitions(),
      thread: action.task_id,
      payload: { actionID, nextAttemptAt: context.clock.now() },
    },
  ]);

  return true;
}
