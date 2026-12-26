import type { Card } from '../types.ts';
import type { Refused } from './wallet-refusal.ts';
import { refuseWallet } from './wallet-refusal.ts';

// The card that a payment names, or the only one when it names none.
export function pickCard(cards: readonly Card[], entryID: string | undefined): Card | Refused {
  if (entryID !== undefined) {
    return (
      cards.find((card) => card.entry.id === entryID) ??
      refuseWallet('which-card', 'No card has that ID. wallet_read lists the cards.')
    );
  }

  const [only, another] = cards;

  if (only === undefined) {
    return refuseWallet('which-card', 'The vault holds no card, so nothing can be paid.');
  }

  return another === undefined
    ? only
    : refuseWallet(
        'which-card',
        `The vault holds ${String(cards.length)} cards: ${cards.map((card) => `“${card.label}”`).join(', ')}. Name one in entryID, with the ID that wallet_read gives.`,
      );
}
