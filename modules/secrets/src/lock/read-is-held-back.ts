import type { ActionID, ReadTx } from '@heynixie/kernel';
import type { ServiceScope } from '../sign-in/sign-ins-plan.ts';
import type { LockOptions } from './types.ts';

// What a tap gave an action, and when.
interface HeldTap {
  readonly heldAtMs: number;

  // Whether you do the action right now, so a hold on all of nixie lets it run, as the kernel does.
  readonly isYoursNow: boolean;
}

// Whether an action may no longer use what a tap gave it: it ended, its work was stopped, or its work
// was paused since, also when it goes on again. A hold on the action's own work counts for every
// action.
export async function readIsHeldBack(
  tx: Pick<ReadTx<ServiceScope>, 'readCauseState' | 'readPastHolds' | 'wired'>,
  options: Pick<LockOptions, 'readActionWork'>,
  actionID: ActionID,
  tap: HeldTap,
): Promise<boolean> {
  const work = await options.readActionWork(tx.wired, actionID);

  if (work === null || work.isEnded) {
    return true;
  }

  const state = await tx.readCauseState(work.cause);

  if (state.stopped !== null) {
    return true;
  }

  const past = await tx.readPastHolds(work.cause, tap.heldAtMs);

  const holds = state.held === null ? past : [state.held, ...past];

  return holds.some((hold) => hold.scope === 'cause' || !tap.isYoursNow);
}
