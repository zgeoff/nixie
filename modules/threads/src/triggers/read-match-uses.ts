import type { ReadTx, SubjectRef } from '@heynixie/kernel';
import type { ThreadsScope, When } from '../types.ts';
import { toOfferedName } from './to-offered-name.ts';
import type { TriggerDeps } from './types.ts';

// What the news of a wait would use, as the feature that offers its trigger tells it. Nothing for a
// feature that names none, and for a match that no longer fits the trigger. null while no such
// news can come.
export function readMatchUses(
  tx: Pick<ReadTx<ThreadsScope>, 'wired'>,
  deps: Pick<TriggerDeps, 'getKnown'>,
  when: When,
): Promise<readonly SubjectRef[] | null> {
  const offer = deps.getKnown().offers.get(when.on);
  const read = offer?.offering.options.readMatchUses;

  if (offer === undefined || read === undefined) {
    return Promise.resolve([]);
  }

  const match = offer.trigger.match.safeParse(when.match);

  return match.success
    ? read(offer.offering.getBinding().enterRead(tx.wired), {
        name: toOfferedName(offer),
        match: match.data,
      })
    : Promise.resolve([]);
}
