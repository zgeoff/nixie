import type { ReadTx } from '@heynixie/kernel';
import { toZonedDate } from '../period/to-zoned-date.ts';
import type { SpendingScope } from '../types.ts';
import { readNewestDate } from './read-newest-date.ts';

// The zone whose date is the latest anywhere.
const LATEST_ZONE = 'Pacific/Kiritimati';

// The last date that a charge nixie can't read may carry. The newest charge it can read counts too, so
// a clock that was set back since never puts the loss in the past.
export async function readLostThrough(tx: ReadTx<SpendingScope>): Promise<string> {
  const latest = toZonedDate(tx.nowMs, LATEST_ZONE);

  const newest = await readNewestDate(tx, null);

  return newest !== null && newest > latest ? newest : latest;
}
