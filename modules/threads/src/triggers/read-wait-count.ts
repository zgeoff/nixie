import type { ReadTx } from '@heynixie/kernel';
import type { ThreadsScope } from '../types.ts';
import { readCanWake } from './read-can-wake.ts';
import { selectStandingWaits } from './select-standing-waits.ts';
import type { TriggerDeps } from './types.ts';

// How many waits can still wake the thread.
export async function readWaitCount(
  tx: ReadTx<ThreadsScope>,
  deps: Pick<TriggerDeps, 'getKnown' | 'operationsFor'>,
  threadID: string,
): Promise<number> {
  const rows = await selectStandingWaits(tx).where('thread_id', '=', threadID).execute();

  let count = 0;

  for (const row of rows) {
    const canWake = await readCanWake(tx, deps, row);

    count += canWake ? 1 : 0;
  }

  return count;
}
