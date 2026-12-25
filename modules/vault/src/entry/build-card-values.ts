import type { Sites } from '@heynixie/secrets';

interface CardParts {
  readonly number: string;
  readonly expiry: string;
  readonly code: string;
}

interface CardValue {
  readonly value: string;
  readonly sites: Sites;
}

// The three secrets of a card, in the order that its entry keeps them.
export function buildCardValues(card: CardParts): readonly CardValue[] {
  return [
    { value: card.number, sites: buildCardSites('number') },
    { value: card.expiry, sites: buildCardSites('expiry') },
    { value: card.code, sites: buildCardSites('security-code') },
  ];
}

// A card goes only where an approved payment says.
function buildCardSites(cardPart: 'expiry' | 'number' | 'security-code'): Sites {
  return { approvedByAction: true, placement: { kind: 'typed', cardPart } };
}
