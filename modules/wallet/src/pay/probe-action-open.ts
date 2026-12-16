import type { ActionsTables } from '@heynixie/actions';
import type { WalletContext } from '../types';

// Whether an action has no settled outcome yet: its attempt still runs, or it waits for the user to
// say whether it happened
export async function probeActionOpen(context: WalletContext, actionID: string): Promise<boolean> {
  const row = await context.log.writer.db
    .$extendTables<ActionsTables>()
    .selectFrom('actions')
    .select(['status', 'attempt_open'])
    .where('action_id', '=', actionID)
    .executeTakeFirst();

  return row !== undefined && (row.status === 'unknown' || row.attempt_open === 1);
}
