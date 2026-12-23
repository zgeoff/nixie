import type { ReadTx } from '@heynixie/kernel';
import { SUBJECT_LIST } from '../state/thread-schemas.ts';
import type { ThreadsScope } from '../types.ts';
import { canWaitFire } from './can-wait-fire.ts';
import type { TriggerDeps, WaitRow } from './types.ts';

// Whether a wait that stands can still wake its thread: its trigger is offered and allowed, nobody
// stopped what it was set in, and nothing broke it for good. A thread that refused one firing may
// take the next.
export async function readCanWake(
  tx: Pick<ReadTx<ThreadsScope>, 'readCauseState'>,
  deps: Pick<TriggerDeps, 'getKnown' | 'operationsFor'>,
  row: WaitRow,
): Promise<boolean> {
  const comesOnce = deps.getKnown().offers.get(row.trigger_name)?.trigger.comesOnce === true;

  if (row.broken !== null && (row.broken !== 'refused' || comesOnce)) {
    return false;
  }

  const state = await tx.readCauseState(SUBJECT_LIST.parse(JSON.parse(row.cause)));

  return state.stopped === null && canWaitFire(deps, row);
}
