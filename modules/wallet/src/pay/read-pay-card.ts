import type { DirectResult } from '@heynixie/tools/definition';
import type { EntryFacts } from '@heynixie/vault';
import { refusePay } from './refuse-pay';
import type { PayToolOptions } from './types';

// The card a payment names, or the vault's one card when it names none. A refusal ends the call with
// no card and no approval, and WHICH_CARD lists the cards to choose from.
export async function readPayCard(
  options: PayToolOptions,
  card: string | undefined,
): Promise<EntryFacts | DirectResult> {
  if (card !== undefined) {
    return readNamedCard(options, card);
  }

  const entries = await options.service.readEntries();

  const cards = entries.filter((entry) => entry.kind === 'card' && entry.state !== 'forgotten');
  const [only] = cards;

  if (only === undefined) {
    return refusePay('UNKNOWN_CARD', 'the vault holds no card, so nothing can be paid');
  }

  if (cards.length > 1) {
    const listed = cards.map((entry) => `${entry.account} (${entry.label ?? 'no label'})`);

    return refusePay(
      'WHICH_CARD',
      `the vault holds ${String(cards.length)} cards, so name one in card: ${listed.join(', ')}`,
    );
  }

  return readNamedCard(options, only.account);
}

async function readNamedCard(
  options: PayToolOptions,
  card: string,
): Promise<EntryFacts | DirectResult> {
  const entry = await options.service.readEntryFacts(card);

  if (entry === null || entry.state === 'forgotten') {
    return refusePay('UNKNOWN_CARD', `no card has the ID ${card}; wallet.read lists the cards`);
  }

  if (entry.kind !== 'card') {
    return refusePay('WRONG_KIND', `${card} is not a card, so wallet.pay does not fill it`);
  }

  return entry;
}

export function isCardFacts(value: EntryFacts | DirectResult): value is EntryFacts {
  return 'entryID' in value;
}
