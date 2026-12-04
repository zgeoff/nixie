import type { Transaction } from 'kysely';
import type { ActionsTables } from '../types';
import { buildCancelledCheck } from './build-cancelled-check';

// Whether the action waits for its owner's fresh tap
export async function probeTapWaiting(
  tx: Transaction<unknown>,
  actionID: string,
): Promise<boolean> {
  const row = await tx
    .$extendTables<ActionsTables>()
    .selectFrom('actions')
    .select('action_id')
    .where('action_id', '=', actionID)
    .where('is_tap_held', '=', 1)
    .where((eb) => eb.not(buildCancelledCheck(eb)))
    .executeTakeFirst();

  return row !== undefined;
}
