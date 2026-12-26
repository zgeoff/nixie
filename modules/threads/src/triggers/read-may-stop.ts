import type { ActionOrigin, ReadTx } from '@heynixie/kernel';
import { STOP_WAIT_OPERATION } from '../constants.ts';
import type { ThreadsScope } from '../types.ts';
import { selectStandingWaits } from './select-standing-waits.ts';
import type { TriggerDeps } from './types.ts';

export interface StopQuery {
  // The feature that offers the trigger, which the service knows from the use.
  readonly feature: string;
  readonly waitID: string;
  readonly by: Pick<ActionOrigin, 'actor' | 'cause' | 'mayUse'>;
}

// Whether whoever acts may stop a wait for one of the feature's triggers. A feature's own waiter
// says, and only the user may stop one whose waiter says nothing. Any other wait is for whoever may
// stop waits at all.
export async function readMayStop(
  tx: ReadTx<ThreadsScope>,
  deps: Pick<TriggerDeps, 'getKnown'>,
  userID: string,
  query: StopQuery,
): Promise<boolean> {
  const known = deps.getKnown();

  const row = await selectStandingWaits(tx).where('wait_id', '=', query.waitID).executeTakeFirst();

  if (row === undefined || known.offers.get(row.trigger_name)?.feature !== query.feature) {
    return false;
  }

  if (row.owner !== 'waiter') {
    return query.by.mayUse(STOP_WAIT_OPERATION);
  }

  const waiting = known.waiters.get(row.feature)?.waiting;
  const mayStop = waiting?.options.mayStop;

  if (waiting === undefined || mayStop === undefined) {
    return query.by.actor.id === userID;
  }

  return mayStop(
    waiting.getBinding().enterRead(tx.wired),
    { key: row.key, waitID: row.wait_id },
    query.by,
  );
}
