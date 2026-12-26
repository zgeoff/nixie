import type { Sites } from '@heynixie/secrets';
import { buildCardSites } from './build-card-sites.ts';

interface CardParts {
  readonly number: string;
  readonly expiry: string;
  readonly code: string;
}

interface CardValue {
  readonly value: string;
  readonly sites: Sites;
}

// The one secret of a card, as JSON of its parts.
export function buildCardValue(card: CardParts): CardValue {
  const value = JSON.stringify({ number: card.number, expiry: card.expiry, code: card.code });

  return { value, sites: buildCardSites() };
}
