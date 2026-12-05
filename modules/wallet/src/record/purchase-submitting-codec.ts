import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';

// Written before the guest is asked to submit, so an attempt that a crash cut short with this
// record is an unknown outcome. It holds each plain field that `purchase.recorded` takes, so an
// answer that the purchase happened writes the record without the page.
export const purchaseSubmittingCodec = defineRecordCodec(
  'purchase.submitting',
  z.object({
    actionID: z.string(),
    attempt: z.int(),

    // the short ID that purchase.recorded will carry
    purchase: z.string(),

    // micros of the page's currency: the amount the assistant declared
    amountMicros: z.int(),
    currency: z.string(),

    // USD micros: the amount the budget counts
    chargedMicros: z.int(),

    // the exchange rate and its date, null when the page is in USD
    rate: z.string().nullable(),
    merchant: z.string(),

    // 'lift', or the ID of the approval that let the purchase through
    approval: z.string(),

    // the card entry's fingerprint
    card: z.string(),
    repeats: z.enum(['monthly', 'yearly']).nullable(),
  }),
);
