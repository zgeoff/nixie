import type { ReadTx } from '@heynixie/kernel';
import type { ThreadsScope, When } from '../types.ts';
import { findTimingRefusal } from './find-timing-refusal.ts';
import { findWhenRefusal } from './find-when-refusal.ts';
import { pickExpiresAtMs } from './pick-expires-at-ms.ts';
import { pickWaitTriggers } from './pick-wait-triggers.ts';
import { readMatchUses } from './read-match-uses.ts';
import { toOfferedName } from './to-offered-name.ts';
import type { Refused, TriggerDeps, WaitDraft } from './types.ts';

// Why a new wait is refused now, or null: for its trigger or the shape of its match, then by the
// feature that offers the trigger, then for its window or its end.
export async function readWaitRefusal(
  tx: ReadTx<ThreadsScope>,
  deps: Pick<TriggerDeps, 'getKnown' | 'operationsFor' | 'targets'>,
  draft: WaitDraft,
): Promise<Refused | null> {
  const offers = deps.getKnown().offers;

  const allowed =
    draft.isHeldToColumn === false
      ? [...offers.keys()]
      : pickWaitTriggers(draft.grant, deps.operationsFor, (name) => offers.has(name));

  const unfit = findWhenRefusal(draft.when, allowed, offers);

  if (unfit !== null) {
    return unfit;
  }

  const refused = await readSourceRefusal(tx, deps, draft.when);

  // A trigger that comes once and can be missed comes at that time.
  const comesAtMs =
    offers.get(draft.when.on)?.trigger.comesOnce === true
      ? pickExpiresAtMs({ offers }, draft.when)
      : null;

  const timed = refused ?? findTimingRefusal(draft, { nowMs: tx.nowMs, comesAtMs });

  return timed ?? readHearerRefusal(tx, deps, draft);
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

// Refuses the trigger of a whole thread that no agent there could hear. A wait that a feature sets
// stands anyway, since an agent that joins later may hear it.
async function readHearerRefusal(
  tx: ReadTx<ThreadsScope>,
  deps: Pick<TriggerDeps, 'getKnown' | 'targets'>,
  draft: WaitDraft,
): Promise<Refused | null> {
  const needs = deps.getKnown().offers.get(draft.when.on)?.trigger.needs;

  if (
    needs === undefined ||
    draft.owner !== 'thread' ||
    draft.target === undefined ||
    draft.target.agentID !== null
  ) {
    return null;
  }

  const uses = await readMatchUses(tx, deps, draft.when);

  // The source refuses a wait itself while it can bring no news.
  if (uses === null) {
    return null;
  }

  const hearers = await deps.targets?.readHearers(tx.wired, {
    threadID: draft.target.id,
    needs,
    uses,
  });

  return hearers?.length === 0
    ? {
        kind: 'refused',
        path: 'threadID',
        reason: `No agent in this thread could hear this trigger, because none of them may use ${needs} on what it waits for. Add an agent that may to the thread, or give one there that tool or account.`,
      }
    : null;
}
