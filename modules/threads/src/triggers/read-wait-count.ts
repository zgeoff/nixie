import type { ReadTx } from '@heynixie/kernel';
import { SUBJECT_LIST } from '../state/thread-schemas.ts';
import type { ThreadsScope } from '../types.ts';
import { canWaitFire } from './can-wait-fire.ts';
import { selectStandingWaits } from './select-standing-waits.ts';
import type { TriggerDeps } from './types.ts';

// How many waits that wake the thread can still fire: they stand, their trigger is offered and allowed,
// nobody stopped what they were set in, and nothing broke them for good. A thread that refused one
// firing may take the next.
export async function readWaitCount(
  tx: ReadTx<ThreadsScope>,
  deps: Pick<TriggerDeps, 'getKnown' | 'operationsFor'>,
  threadID: string,
): Promise<number> {
  const rows = await selectStandingWaits(tx).where('thread_id', '=', threadID).execute();

  const offers = deps.getKnown().offers;
  let count = 0;

  for (const row of rows) {
    const comesOnce = offers.get(row.trigger_name)?.trigger.comesOnce === true;

    if (row.broken !== null && (row.broken !== 'refused' || comesOnce)) {
      continue;
    }

    const state = await tx.readCauseState(SUBJECT_LIST.parse(JSON.parse(row.cause)));

    if (state.stopped === null && canWaitFire(deps, row)) {
      count += 1;
    }
  }

  return count;
}
