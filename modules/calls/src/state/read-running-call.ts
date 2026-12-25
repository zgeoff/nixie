import type { ReadTx } from '@heynixie/kernel';
import type { CallRow, CallsScope } from '../types.ts';

// The one call that hasn't ended, or null. A ring that nobody has answered counts.
export async function readRunningCall(tx: Pick<ReadTx<CallsScope>, 'db'>): Promise<CallRow | null> {
  const row = await tx.db
    .selectFrom('calls_calls')
    .selectAll()
    .where('state', '!=', 'ended')
    .executeTakeFirst();

  return row ?? null;
}
