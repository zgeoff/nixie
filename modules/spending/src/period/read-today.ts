import type { WiredRead } from '@heynixie/kernel';
import type { ReadZone } from '../types.ts';
import { toZonedDate } from './to-zoned-date.ts';

interface TodayTx {
  readonly wired: WiredRead;
  readonly nowMs: number;
}

// Today's date where the user is.
export async function readToday(tx: TodayTx, readZone: ReadZone): Promise<string> {
  const zone = await readZone(tx.wired);

  return toZonedDate(tx.nowMs, zone);
}
