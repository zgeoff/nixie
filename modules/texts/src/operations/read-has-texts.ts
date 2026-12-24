import type { ReadTx } from '@heynixie/kernel';
import { readArrivedRows } from '../state/read-arrived-rows.ts';
import { readHasNumber } from '../state/read-has-number.ts';
import type { TextsScope } from '../types.ts';

// Whether there is anything to read: a number that takes texts, or a text that is kept from one that
// was connected.
export async function readHasTexts(tx: ReadTx<TextsScope>): Promise<boolean> {
  const hasNumber = await readHasNumber(tx);

  if (hasNumber) {
    return true;
  }

  const rows = await readArrivedRows(tx, { before: null, limit: 1 });

  return rows.length > 0;
}
