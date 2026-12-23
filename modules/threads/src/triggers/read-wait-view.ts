import type { ReadTx } from '@heynixie/kernel';
import type { ThreadsScope, WaitView } from '../types.ts';
import { canWaitFire } from './can-wait-fire.ts';
import { readStandingWait } from './read-standing-wait.ts';
import { readWaitMatch } from './read-wait-match.ts';
import type { TriggerDeps } from './types.ts';

// The waiter's wait under its key as it stands now, or null for none, one past its end, or one whose
// match was forgotten.
export async function readWaitView(
  tx: ReadTx<ThreadsScope>,
  deps: Pick<TriggerDeps, 'getKnown' | 'operationsFor'>,
  feature: string,
  key: string,
): Promise<WaitView | null> {
  const row = await readStandingWait(tx, { owner: 'waiter', feature, key });

  const match = row === null ? undefined : await readWaitMatch(tx, row);

  if (row === null || match === undefined) {
    return null;
  }

  const offer = deps.getKnown().offers.get(row.trigger_name);
  const offering = offer?.offering;
  const readNextAtMs = offering?.options.readNextAtMs;

  const nextAtMs =
    offering === undefined || readNextAtMs === undefined
      ? null
      : await readNextAtMs(offering.getBinding().enterRead(tx.wired), {
          waitID: row.wait_id,
          on: row.trigger_name,
          match,
        });

  return {
    waitID: row.wait_id,
    on: row.trigger_name,
    match,
    canFire: canWaitFire(deps, row),
    broken: row.broken,
    comesOnce: offer?.trigger.comesOnce === true,
    nextAtMs,
  };
}
