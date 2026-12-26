import type { ReadTx } from '@heynixie/kernel';
import type { GoogleScope, ItemRow } from '../types.ts';

// The latest row of the item that a digest names, or null for one that nixie never showed.
export async function readItemRow(
  tx: Pick<ReadTx<GoogleScope>, 'db'>,
  digest: string,
): Promise<ItemRow | null> {
  const row = await tx.db
    .selectFrom('google_items')
    .selectAll()
    .where('digest', '=', digest)
    .orderBy('seq', 'desc')
    .executeTakeFirst();

  return row ?? null;
}
