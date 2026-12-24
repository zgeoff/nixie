import type { KnownTriggers } from './collect-triggers.ts';
import { toOfferedName } from './to-offered-name.ts';
import type { When } from './types.ts';

// The first time at which nobody can wait for this any more, as the feature that offers it says, or
// null.
export function pickTooLateAtMs(known: Pick<KnownTriggers, 'offers'>, when: When): number | null {
  const offer = known.offers.get(when.on);

  if (offer?.offering.options.pickTooLateAtMs === undefined) {
    return null;
  }

  const match = offer.trigger.match.safeParse(when.match);

  return match.success
    ? offer.offering.options.pickTooLateAtMs({ name: toOfferedName(offer), match: match.data })
    : null;
}
