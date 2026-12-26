import type { Cards, WalletReadTx } from '../types.ts';
import type { PayInput } from './build-pay-input.ts';
import { readPayCard } from './read-pay-card.ts';

// The secrets that a payment may open: those of the card that it names, or of your only one. Empty for
// one that names none that you have.
export async function readRefsToOpen(
  tx: Pick<WalletReadTx, 'wired'>,
  cards: Pick<Cards, 'listCards' | 'readCard'>,
  input: Pick<PayInput, 'entryID'>,
): Promise<readonly string[]> {
  const card = await readPayCard(tx, cards, input.entryID);

  return 'refusal' in card ? [] : card.refs;
}
