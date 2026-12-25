import type { WiredRead } from '@heynixie/kernel';
import type { ReadZone } from '../types.ts';
import { toZonedDate } from './to-zoned-date.ts';

interface TodayTx {
  readonly wired: WiredRead;
  readonly nowMs: number;
}

// Today's date where the user is. With no zone that can be read it is the date in UTC, so a fault
// never leaves a charge without a day to count in.
export async function readToday(tx: TodayTx, readZone: ReadZone): Promise<string> {
  try {
    const zone = await readZone(tx.wired);

    return toZonedDate(tx.nowMs, zone);
  } catch {
    return toZonedDate(tx.nowMs, 'UTC');
  }
}
