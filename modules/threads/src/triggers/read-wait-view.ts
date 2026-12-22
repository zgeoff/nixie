import type { ReadTx } from '@heynixie/kernel';
import type { ThreadsScope, WaitView } from '../types.ts';
import { pickWaitTriggers } from './pick-wait-triggers.ts';
import { readWaitMatch } from './read-wait-match.ts';
import { readWaitRow } from './read-wait-row.ts';
import { toWaitGrant } from './to-wait-grant.ts';
import type { TriggerDeps } from './types.ts';

// The waiter's wait under its key as it stands now, or null for none or one whose match was
// forgotten.
export async function readWaitView(
  tx: ReadTx<ThreadsScope>,
  deps: Pick<TriggerDeps, 'getKnown' | 'operationsFor'>,
  feature: string,
  key: string,
): Promise<WaitView | null> {
  const row = await readWaitRow(tx, feature, key);

  const match = row === null ? undefined : await readWaitMatch(tx, row);

  if (row === null || match === undefined) {
    return null;
  }

  const offers = deps.getKnown().offers;

  const canFire = pickWaitTriggers(toWaitGrant(row), deps.operationsFor, (name) =>
    offers.has(name),
  ).includes(row.trigger_name);

  const offer = offers.get(row.trigger_name);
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
    canFire,
    broken: row.broken,
    comesOnce: offer?.trigger.comesOnce === true,
    nextAtMs,
  };
}
