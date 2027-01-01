import type { ActionOrigin, ReadTx } from '@heynixie/kernel';
import { STOP_WAIT_OPERATION } from '../constants.ts';
import type { ThreadsScope } from '../types.ts';
import { selectStandingWaits } from './select-standing-waits.ts';
import type { TriggerDeps } from './types.ts';

export interface StopQuery {
  // The feature that offers the trigger, which the service knows from the use.
  readonly feature: string;
  readonly waitID: string;
  readonly by: Pick<ActionOrigin, 'mayUse'>;
}

// Whether whoever acts may stop a wait for one of the feature's triggers.
export async function readMayStop(
  tx: ReadTx<ThreadsScope>,
  deps: Pick<TriggerDeps, 'getKnown'>,
  query: StopQuery,
): Promise<boolean> {
  const known = deps.getKnown();

  const row = await selectStandingWaits(tx).where('wait_id', '=', query.waitID).executeTakeFirst();

  if (row === undefined || known.offers.get(row.trigger_name)?.feature !== query.feature) {
    return false;
  }

  return query.by.mayUse(STOP_WAIT_OPERATION);
}
