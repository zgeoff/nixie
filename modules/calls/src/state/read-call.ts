import type { ReadTx } from '@heynixie/kernel';
import type { CallRow, CallsScope } from '../types.ts';

export async function readCall(
  tx: Pick<ReadTx<CallsScope>, 'db'>,
  callID: string,
): Promise<CallRow | null> {
  const row = await tx.db
    .selectFrom('calls_calls')
    .selectAll()
    .where('call_id', '=', callID)
    .executeTakeFirst();

  return row ?? null;
}
