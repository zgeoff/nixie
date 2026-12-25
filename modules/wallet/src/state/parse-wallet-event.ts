import type { JsonObject } from '@heynixie/kernel';
import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';
import { ITEM_KINDS, PURCHASE_KINDS, RATES_KINDS } from '../constants.ts';

const id = z.string().min(1);

const purchased = z.object({
  actionID: id,
  threadID: id.nullable(),
  itemID: id,
  purchasedAtMs: z.int(),
  amountMicros: z.int(),
  currency: z.string(),
  pageTotalMicros: z.int().nullable(),
  chargedMicros: z.int().nullable(),
  rate: z.object({ dollars: z.string(), date: z.string() }).nullable(),
  shop: z.string(),
  cardID: id,
  status: z.enum(['paid', 'unconfirmed']),
  allowedBy: z.enum(['approval', 'rule']),
  repeats: z.enum(['monthly', 'yearly']).nullable(),
});

export type PurchasedClear = z.infer<typeof purchased>;

const started = z.object({ actionID: id, allowedBy: purchased.shape.allowedBy });
const rates = z.object({ dollars: z.record(z.string(), z.string()), date: z.string() });

// The one reader of what the wallet's events keep. It throws for what doesn't fit.
export const parseWalletEvent = {
  // what an event keeps in the clear
  started: (clear: JsonObject) => parseStored(PURCHASE_KINDS.started, started, clear),
  purchased: (clear: JsonObject) => parseStored(PURCHASE_KINDS.purchased, purchased, clear),
  rates: (clear: JsonObject) => parseStored(RATES_KINDS.read, rates, clear),

  // what it seals
  item: (payload: JsonObject) =>
    parseStored(ITEM_KINDS.kept, z.object({ item: z.string() }), payload).item,
};
