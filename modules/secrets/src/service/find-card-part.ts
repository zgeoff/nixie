import type { CardPart } from '../types.ts';
import type { Sites } from './attach-use.ts';

// The part of a card that a secret typed at these sites is, as a page fill reads it.
export function findCardPart(sites: Sites | null): CardPart | undefined {
  return sites?.placement.kind === 'typed' ? sites.placement.cardPart : undefined;
}
