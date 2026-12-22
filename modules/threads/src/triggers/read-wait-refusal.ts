import type { ReadTx } from '@heynixie/kernel';
import type { NewWait, ThreadsScope } from '../types.ts';
import { findTimingRefusal } from './find-timing-refusal.ts';
import { findWhenRefusal } from './find-when-refusal.ts';
import { pickWaitTriggers } from './pick-wait-triggers.ts';
import type { WaitGrant } from './pick-wait-triggers.ts';
import type { Refused, TriggerDeps } from './types.ts';

// Why a new wait is refused now, or null: for its trigger or the shape of its match, then by the
// feature that offers the trigger, then for its window or its end.
export async function readWaitRefusal(
  tx: ReadTx<ThreadsScope>,
  deps: Pick<TriggerDeps, 'getKnown' | 'operationsFor'>,
  grant: WaitGrant,
  wait: NewWait,
): Promise<Refused | null> {
  const offers = deps.getKnown().offers;
  const allowed = pickWaitTriggers(grant, deps.operationsFor, (name) => offers.has(name));
  const unfit = findWhenRefusal(wait.when, allowed, offers);

  if (unfit !== null) {
    return unfit;
  }

  const refused = await readSourceRefusal(tx, deps, wait.when);

  return refused ?? findTimingRefusal(wait, tx.nowMs);
}

// What the feature that offers the trigger has against the wait, asked as that feature.
async function readSourceRefusal(
  tx: ReadTx<ThreadsScope>,
  deps: Pick<TriggerDeps, 'getKnown'>,
  when: NewWait['when'],
): Promise<Refused | null> {
  const offer = deps.getKnown().offers.get(when.on);

  if (offer?.offering.options.checkWait === undefined) {
    return null;
  }

  const match: unknown = offer.trigger.match.parse(when.match);

  const reason = await offer.offering.options.checkWait(
    offer.offering.getBinding().enterRead(tx.wired),
    { name: when.on.slice(offer.feature.length + 1), match },
  );

  return reason === null ? null : { kind: 'refused', path: 'match', reason };
}
