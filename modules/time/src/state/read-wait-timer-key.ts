import type { ReadTx } from '@heynixie/kernel';
import type { TimeScope } from '../types.ts';
import { readTimerRow } from './read-timer-row.ts';

// The key as the time feature gives it to the timers service.
export async function readWaitTimerKey(tx: Pick<ReadTx<TimeScope>, 'db'>, waitID: string) {
  const time = await readTimerRow(tx, waitID);

  return time?.timer_key ?? null;
}
