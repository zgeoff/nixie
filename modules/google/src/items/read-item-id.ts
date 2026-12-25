import type { ReadTx } from '@heynixie/kernel';
import type { GoogleScope } from '../types.ts';
import { buildItemDigest } from './build-item-digest.ts';
import type { GoogleItem } from './build-item-digest.ts';
import { readItemRow } from './read-item-row.ts';

// nixie's ID of an item of Google's, or null for one that nixie never showed or that you forgot, which
// comes back as a new item.
export async function readItemID(
  tx: Pick<ReadTx<GoogleScope>, 'db' | 'fingerprint' | 'readSubjectState'>,
  item: GoogleItem,
): Promise<string | null> {
  const row = await readItemRow(tx, buildItemDigest(tx, item));

  if (row === null) {
    return null;
  }

  const state = await tx.readSubjectState({ type: item.type, id: row.item_id });

  return state === 'present' ? row.item_id : null;
}
