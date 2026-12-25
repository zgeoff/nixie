import { field } from '@heynixie/kernel';
import { z } from 'zod';
import type { Cards } from '../types.ts';

const purchaseID = z.string().meta({ field: 'id', subjectType: 'wallet.purchase' });
const repeats = z.enum(['monthly', 'yearly']);

const purchase = z.object({
  purchaseID,
  atMs: field.time(),
  shop: z.string(),
  amount: z.string(),

  // in dollars, or null when nixie knew no rate
  charged: z.string().nullable(),
  status: z.enum(['paid', 'unconfirmed', 'not-charged']),

  // null once you forgot it
  item: z.string().nullable(),
  allowedBy: z.enum(['approval', 'rule']),
  repeats: repeats.nullable(),
});

// What only your page shows.
const pageDetail = z.object({
  purchaseID,
  pageTotal: z.string().nullable(),
  actionID: z.string(),
  threadID: z.string().nullable(),
});

const shop = z.object({ shop: z.string(), spent: z.string(), purchases: z.int() });

const page = z.object({
  shops: z.array(shop).readonly(),

  // what the cards that you forgot spent together
  forgottenCards: z.string(),

  // how many purchases of the month have no price in dollars
  unpriced: z.int(),
  details: z.array(pageDetail).readonly(),
});

const repeatingPurchase = z.object({
  purchaseID,
  shop: z.string(),
  item: z.string().nullable(),
  repeats: repeats.nullable(),
  charged: z.string().nullable(),
});

// The page part is for you alone.
const fixedOutput = z.object({
  month: z.string(),
  purchases: z.array(purchase).readonly(),
  repeating: z.array(repeatingPurchase).readonly(),
  next: purchaseID.nullable(),
  page: page.exactOptional(),
});

const anyID = z.string();
const cardFields = { label: z.string(), isLocked: z.boolean(), spent: z.string() };

// What reading the wallet gives.
export function buildWalletOutput(types: Pick<Cards, 'entryType' | 'groupType'>) {
  const card = z.object({
    ...cardFields,
    entryID: anyID.meta({ field: 'id', subjectType: types.entryType }),
    groupID: anyID.meta({ field: 'id', subjectType: types.groupType }),
  });

  return fixedOutput.extend({ cards: z.array(card).readonly() });
}
