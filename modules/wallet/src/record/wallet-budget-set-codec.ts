import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';

// A card's monthly limit, which an older release wrote when a card was added and each time its limit
// changed. The bank's limit on the card replaced it, so nothing reads the record now, and the kind
// stays so that the log still replays.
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
