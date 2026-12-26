import type { Card, Cards, WalletReadTx } from '../types.ts';
import { pickCard } from './pick-card.ts';
import type { Refused } from './wallet-refusal.ts';

// The card that a payment names, or your only one when it names none.
export async function readPayCard(
  tx: Pick<WalletReadTx, 'wired'>,
  cards: Pick<Cards, 'listCards' | 'readCard'>,
  entryID: string | undefined,
): Promise<Card | Refused> {
  if (entryID === undefined) {
    const held = await cards.listCards(tx.wired);

    return pickCard(held, entryID);
  }

  const named = await cards.readCard(tx.wired, entryID);

  const found = named === null ? [] : [named];

  return pickCard(found, entryID);
}
