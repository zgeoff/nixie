import { listBindings } from '../binding/list-bindings.ts';
import type { CardPart, Sites } from '../types.ts';

// The part of a card that a secret typed at these sites is, as a page fill reads it. Every binding of
// a list has the same.
export function findCardPart(sites: Sites | null): CardPart | undefined {
  if (sites === null) {
    return undefined;
  }

  if ('approvedByAction' in sites) {
    return sites.placement.cardPart;
  }

  const placement = listBindings(sites)[0]?.placement;

  return placement?.kind === 'typed' ? placement.cardPart : undefined;
}
