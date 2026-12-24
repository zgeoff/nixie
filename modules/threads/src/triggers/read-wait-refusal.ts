import type { ReadTx } from '@heynixie/kernel';
import type { ThreadsScope, When } from '../types.ts';
import { findTimingRefusal } from './find-timing-refusal.ts';
import { findWhenRefusal } from './find-when-refusal.ts';
import { pickTooLateAtMs } from './pick-too-late-at-ms.ts';
import { pickWaitTriggers } from './pick-wait-triggers.ts';
import { toOfferedName } from './to-offered-name.ts';
import type { Refused, TriggerDeps, WaitDraft } from './types.ts';

// Why a new wait is refused now, or null: for its trigger or the shape of its match, then by the
// feature that offers the trigger, then for its window or its end.
export async function readWaitRefusal(
  tx: ReadTx<ThreadsScope>,
  deps: Pick<TriggerDeps, 'getKnown' | 'operationsFor'>,
  draft: WaitDraft,
): Promise<Refused | null> {
  const offers = deps.getKnown().offers;
  const allowed = pickWaitTriggers(draft.grant, deps.operationsFor, (name) => offers.has(name));
  const unfit = findWhenRefusal(draft.when, allowed, offers);

  if (unfit !== null) {
    return unfit;
  }

  const refused = await readSourceRefusal(tx, deps, draft.when);

  // A trigger that comes once and can be missed comes at that time.
  const comesAtMs =
    offers.get(draft.when.on)?.trigger.comesOnce === true
      ? pickTooLateAtMs({ offers }, draft.when)
      : null;

  return refused ?? findTimingRefusal(draft, { nowMs: tx.nowMs, comesAtMs });
}

// What the feature that offers the trigger has against the wait, asked as that feature.
async function readSourceRefusal(
  tx: ReadTx<ThreadsScope>,
  deps: Pick<TriggerDeps, 'getKnown'>,
  when: When,
): Promise<Refused | null> {
  const offer = deps.getKnown().offers.get(when.on);

  if (offer?.offering.options.checkWait === undefined) {
    return null;
  }

  const match: unknown = offer.trigger.match.parse(when.match);

  const reason = await offer.offering.options.checkWait(
    offer.offering.getBinding().enterRead(tx.wired),
    { name: toOfferedName(offer), match },
  );

  return reason === null ? null : { kind: 'refused', path: 'match', reason };
}
