import type { ReadTx } from '@heynixie/kernel';
import { readTimer } from '../timers/read-timer.ts';
import type { TimersScope } from '../types.ts';
import { readRepeatNext } from './read-repeat-next.ts';
import type { NextTimesQuery } from './read-repeat-next.ts';
import { readRepeat } from './read-repeat.ts';
import type { ReadZone } from './write-repeat-armed.ts';

// The next times under a key: those of its repeat, or the one time of a timer that stands alone.
export async function readNextTimes(
  tx: ReadTx<TimersScope>,
  readZone: ReadZone,
  query: NextTimesQuery,
): Promise<readonly number[]> {
  const repeat = await readRepeat(tx.db, query.key);

  if (repeat !== undefined) {
    return readRepeatNext(tx, readZone, query);
  }

  const timer = await readTimer(tx.db, query.key);

  return timer?.state === 'pending' ? [timer.dueAtMs] : [];
}
