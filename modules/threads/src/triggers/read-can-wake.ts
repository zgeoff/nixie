import type { JsonValue, ReadTx } from '@heynixie/kernel';
import { SUBJECT_LIST } from '../state/thread-schemas.ts';
import type { ThreadsScope } from '../types.ts';
import { canWaitListen, isThreadWait } from './can-wait-listen.ts';
import { readMatchUses } from './read-match-uses.ts';
import { readWaitHearers } from './read-wait-hearers.ts';
import type { TriggerDeps, WaitRow } from './types.ts';

// Whether a wait that stands can still wake somebody: its trigger is offered and allowed, nobody
// stopped what it was set in, nothing broke it for good, and for the trigger of a whole thread, an
// agent there could hear it and use what its news uses. A thread that refused one firing may take the next.
export async function readCanWake(
  tx: Pick<ReadTx<ThreadsScope>, 'readCauseState' | 'wired'>,
  deps: Pick<TriggerDeps, 'getKnown' | 'operationsFor' | 'targets'>,
  row: WaitRow,
  match: JsonValue,
): Promise<boolean> {
  const comesOnce = deps.getKnown().offers.get(row.trigger_name)?.trigger.comesOnce === true;

  if (row.broken !== null && (row.broken !== 'refused' || comesOnce)) {
    return false;
  }

  const state = await tx.readCauseState(SUBJECT_LIST.parse(JSON.parse(row.cause)));

  if (state.stopped !== null || !canWaitListen(deps, row)) {
    return false;
  }

  if (!isThreadWait(row)) {
    return true;
  }

  const uses = await readMatchUses(tx, deps, { on: row.trigger_name, match });

  if (uses === null) {
    return false;
  }

  const hearers = await readWaitHearers(tx, deps, row, uses);

  return hearers.length > 0;
}
