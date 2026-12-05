import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';

// A card's monthly limit, set when the card is added and each time its limit changes. The newest
// record of a budget holds its limit.
export const walletBudgetSetCodec = defineRecordCodec(
  'wallet.budget_set',
  z.object({
    // the card entry's account
    account: z.string(),

    // the name of the card's budget in the ledger
    budgetID: z.string(),

    // the limit in USD micros
    limitMicros: z.int().positive(),
  }),
);
