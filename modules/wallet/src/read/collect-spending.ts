import type { PurchaseRow } from '../types.ts';

type CountedPurchase = Pick<PurchaseRow, 'card_id' | 'charged_micros' | 'shop'>;

interface ShopSpending {
  readonly shop: string;
  readonly chargedMicros: number;
  readonly purchases: number;
}

export interface Spending {
  // by the card's ID, with none for a card that paid nothing
  readonly perCard: ReadonlyMap<string, number>;

  // what the cards that you forgot spent together
  readonly forgottenMicros: number;

  // highest first
  readonly shops: readonly ShopSpending[];

  // the purchases with no price in dollars, which no figure above counts
  readonly unpriced: number;
}

// Adds up the purchases of a month.
export function collectSpending(
  purchases: readonly CountedPurchase[],
  heldCardIDs: ReadonlySet<string>,
): Spending {
  const perCard = new Map<string, number>();
  const shops = new Map<string, ShopSpending>();

  let forgottenMicros = 0;
  let unpriced = 0;

  for (const purchase of purchases) {
    const charged = purchase.charged_micros;

    if (charged === null) {
      unpriced += 1;
    } else {
      if (heldCardIDs.has(purchase.card_id)) {
        perCard.set(purchase.card_id, (perCard.get(purchase.card_id) ?? 0) + charged);
      } else {
        forgottenMicros += charged;
      }

      const before = shops.get(purchase.shop);

      shops.set(purchase.shop, {
        shop: purchase.shop,
        chargedMicros: (before?.chargedMicros ?? 0) + charged,
        purchases: (before?.purchases ?? 0) + 1,
      });
    }
  }

  return {
    perCard,
    forgottenMicros,
    shops: [...shops.values()].toSorted((left, right) => right.chargedMicros - left.chargedMicros),
    unpriced,
  };
}
