import type { Kysely } from 'kysely';
import type { WalletTables } from '../types';
import { formatUSD } from './format-usd';

export interface SpendingCard {
  // the account of a card the vault holds, or null for the row that sums every card it forgot
  readonly shortID: string | null;
  readonly label: string;
  readonly spent: string;
}

export interface SpendingMerchant {
  readonly merchant: string;
  readonly spent: string;
  readonly purchases: number;
}

export interface Spending {
  readonly cards: readonly SpendingCard[];
  readonly merchants: readonly SpendingMerchant[];

  // purchases this month with no charge in dollars, which no figure above counts
  readonly unpriced: number;
}

export interface SpendingCardFacts {
  readonly account: string;
  readonly label: string;
}

// What nixie spent in one UTC month: each card the vault holds with its total, a row for the cards
// it forgot, and each merchant, highest first. An unconfirmed purchase counts until the user marks
// it as never charged. A purchase with no charge in dollars counts only in `unpriced`.
export async function readSpending(
  db: Kysely<unknown>,
  month: string,
  cards: readonly SpendingCardFacts[],
): Promise<Spending> {
  const [year, number] = month.split('-').map(Number);
  const startsAt = Date.UTC(year ?? 1970, (number ?? 1) - 1, 1);
  const endsAt = Date.UTC(year ?? 1970, number ?? 1, 1);
  const tables = db.$extendTables<WalletTables>();

  const purchases = await tables
    .selectFrom('wallet_purchases')
    .select(['merchant', 'card', 'charged_micros'])
    .where('status', '!=', 'not_charged')
    .where('recorded_at', '>=', startsAt)
    .where('recorded_at', '<', endsAt)
    .execute();

  const fingerprints = await tables
    .selectFrom('vault_entries')
    .select(['account', 'fingerprint'])
    .where('kind', '=', 'card')
    .execute();

  const accountOf = new Map(
    fingerprints.flatMap((row) =>
      row.fingerprint === null ? [] : [[row.fingerprint, row.account] as const],
    ),
  );

  const held = new Set(cards.map((card) => card.account));
  const perCard = new Map<string | null, number>(cards.map((card) => [card.account, 0]));
  const perMerchant = new Map<string, { micros: number; purchases: number }>();

  let unpriced = 0;
  let forgotten = 0;

  for (const purchase of purchases) {
    if (purchase.charged_micros === null) {
      unpriced += 1;
      continue;
    }

    const account = accountOf.get(purchase.card);

    if (account !== undefined && held.has(account)) {
      perCard.set(account, (perCard.get(account) ?? 0) + purchase.charged_micros);
    } else {
      forgotten += purchase.charged_micros;
    }

    const seen = perMerchant.get(purchase.merchant) ?? { micros: 0, purchases: 0 };

    perMerchant.set(purchase.merchant, {
      micros: seen.micros + purchase.charged_micros,
      purchases: seen.purchases + 1,
    });
  }

  return {
    cards: [
      ...cards.map((card) => ({
        shortID: card.account,
        label: card.label,
        spent: formatSpent(perCard.get(card.account) ?? 0),
      })),
      { shortID: null, label: 'Forgotten cards', spent: formatSpent(forgotten) },
    ],
    merchants: [...perMerchant]
      .toSorted(([, left], [, right]) => right.micros - left.micros)
      .map(([merchant, total]) => ({
        merchant,
        spent: formatSpent(total.micros),
        purchases: total.purchases,
      })),
    unpriced,
  };
}

// dollars with cents, with no currency code
function formatSpent(micros: number): string {
  return formatUSD(micros).replace(/ USD$/u, '');
}
