import { pickWaitTriggers } from './pick-wait-triggers.ts';
import { toWaitGrant } from './to-wait-grant.ts';
import type { TriggerDeps, WaitRow } from './types.ts';

// Whether an installed feature offers the wait's trigger and the wait may hear it, by the table as it
// is now.
export function canWaitFire(
  deps: Pick<TriggerDeps, 'getKnown' | 'operationsFor'>,
  row: WaitRow,
): boolean {
  const offers = deps.getKnown().offers;

  return pickWaitTriggers(toWaitGrant(row), deps.operationsFor, (name) =>
    offers.has(name),
  ).includes(row.trigger_name);
}
