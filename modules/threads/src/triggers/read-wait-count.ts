import type { ReadTx } from '@heynixie/kernel';
import type { ThreadsScope } from '../types.ts';
import { hasAnswered } from './has-answered.ts';
import { readCanWake } from './read-can-wake.ts';
import { selectStandingWaits } from './select-standing-waits.ts';
import type { TriggerDeps } from './types.ts';

// How many waits the thread still has something to hear from. One that has brought an operation's answer
// can wake the thread again, and no longer counts.
export async function readWaitCount(
  tx: ReadTx<ThreadsScope>,
  deps: Pick<TriggerDeps, 'getKnown' | 'operationsFor'>,
  threadID: string,
): Promise<number> {
  const rows = await selectStandingWaits(tx).where('thread_id', '=', threadID).execute();

  let count = 0;

  for (const row of rows.filter((one) => !hasAnswered(one))) {
    const canWake = await readCanWake(tx, deps, row);

    count += canWake ? 1 : 0;
  }

  return count;
}
