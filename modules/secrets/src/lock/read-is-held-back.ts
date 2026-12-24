import type { ActionID, ReadTx } from '@heynixie/kernel';
import type { ServiceScope } from '../sign-in/sign-ins-plan.ts';
import type { LockOptions } from './types.ts';

// Whether an action may no longer use what a tap gave it at that time: it ended, its work was
// stopped, or its work was paused since, also when it goes on again.
export async function readIsHeldBack(
  tx: Pick<ReadTx<ServiceScope>, 'readCauseState' | 'readPastHolds' | 'wired'>,
  options: Pick<LockOptions, 'readActionWork'>,
  actionID: ActionID,
  heldAtMs: number,
): Promise<boolean> {
  const work = await options.readActionWork(tx.wired, actionID);

  if (work === null || work.isEnded) {
    return true;
  }

  const state = await tx.readCauseState(work.cause);

  if (state.stopped !== null || state.held !== null) {
    return true;
  }

  const past = await tx.readPastHolds(work.cause, heldAtMs);

  return past.length > 0;
}
