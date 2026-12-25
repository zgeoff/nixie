import type { ReadTx } from '@heynixie/kernel';
import type { TextsScope } from '../types.ts';

// The note of an action whose send began and that nobody has settled, or null for none.
export async function readOpenSendID(
  tx: Pick<ReadTx<TextsScope>, 'db'>,
  actionID: string,
): Promise<string | null> {
  const row = await tx.db
    .selectFrom('texts_open_sends')
    .select('send_id')
    .where('action_id', '=', actionID)
    .executeTakeFirst();

  return row?.send_id ?? null;
}
