import type { CallCard } from '@heynixie/core';
import { clampCard } from './clamp-card.ts';
import type { ShownCard } from './clamp-card.ts';

export interface DrawnCard {
  readonly shown: ShownCard | null;
  readonly cardHash: string;
}

// The card as the owner sees it, and a hash of it with the hold and the state it was drawn from. A
// hold's input never changes, so the same hash means the same action on the same state.
export function digestCard(holdID: string, card: CallCard | null): DrawnCard {
  const shown = card === null ? null : clampCard(card);

  const cardHash = new Bun.CryptoHasher('sha256')
    .update(JSON.stringify([holdID, shown, card?.drawnFrom ?? null]))
    .digest('base64');

  return { shown, cardHash };
}
