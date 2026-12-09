import type { ListedEntry } from '@heynixie/vault';
import type { Kysely } from 'kysely';
import { readSpending } from './read-spending';

export interface ListedCard {
  readonly card: string;
  readonly label: string;
  readonly group: string;
  readonly isLocked: boolean;

  // what nixie spent with the card this month, in dollars with cents
  readonly spent: string;
}

interface CardFacts {
  readonly entries: readonly ListedEntry[];
  readonly db: Kysely<unknown>;

  // the month to total, such as 2026-12
  readonly month: string;
}

// Each card that the vault still holds, with what nixie spent with it in the month
export async function readWalletCards(facts: CardFacts): Promise<readonly ListedCard[]> {
  const cards = facts.entries.filter(
    (entry) => entry.kind === 'card' && entry.state !== 'forgotten',
  );

  const spending = await readSpending(
    facts.db,
    facts.month,
    cards.map((card) => ({ account: card.account, label: card.label ?? '' })),
  );

  return cards.map((card) => ({
    card: card.account,
    label: card.label ?? '',
    group: card.group,
    isLocked: card.isLocked,
    spent: spending.cards.find((row) => row.shortID === card.account)?.spent ?? '0.00',
  }));
}
