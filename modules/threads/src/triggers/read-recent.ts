import type { ReadTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { typeKey } from '../messages/type-key.ts';
import type { Recent, ThreadsScope } from '../types.ts';
import type { Offer } from './collect-triggers.ts';
import { toOfferedName } from './to-offered-name.ts';
import type { TriggerDeps, WaitDraft } from './types.ts';

// What the wait just missed, as the feature that offers its trigger finds it, newest first, or
// nothing when the feature keeps none. What came too long ago, or past the count, is cut.
export async function readRecent(
  tx: ReadTx<ThreadsScope>,
  deps: Pick<TriggerDeps, 'waits'>,
  offer: Offer,
  draft: WaitDraft,
): Promise<readonly Recent[]> {
  const options = offer.offering.options;

  if (options.readRecent === undefined) {
    return [];
  }

  const type = offer.type;

  invariant(type !== null, `${offer.on} is offered, so its feature declares its message type`);

  const sinceMs = tx.nowMs - deps.waits.recentMs;
  const match: unknown = offer.trigger.match.parse(draft.when.match);

  const found = await options.readRecent(offer.offering.getBinding().enterRead(tx.wired), {
    name: toOfferedName(offer),
    match,
    sinceMs,
    limit: deps.waits.recentCount,
    onlyUses: draft.grant.onlyUses,
  });

  return found
    .filter((one) => one.atMs >= sinceMs)
    .slice(0, deps.waits.recentCount)
    .map((one) => ({
      atMs: one.atMs,
      type,
      value: z.json().parse(offer.trigger.message.value.parse(one.value)),
      copies: one.copies,
      [typeKey]: offer.trigger.message,
    }));
}
