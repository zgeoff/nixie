import type { KnownTriggers } from './collect-triggers.ts';
import { toOfferedName } from './to-offered-name.ts';
import type { When } from './types.ts';

// When it is too late to set the wait, as the feature that offers its trigger says, or null.
export function pickTooLateAtMs(known: Pick<KnownTriggers, 'offers'>, when: When): number | null {
  const offer = known.offers.get(when.on);
  const match = offer?.trigger.match.safeParse(when.match);

  return offer === undefined || match?.success !== true
    ? null
    : (offer.offering.options.pickTooLateAtMs?.({
        name: toOfferedName(offer),
        match: match.data,
      }) ?? null);
}
