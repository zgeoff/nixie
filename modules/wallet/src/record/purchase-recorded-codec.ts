import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';

// One purchase for each wallet.pay that clicks submit. Every amount sits in a plain field, which a
// forget leaves, because the budget needs them. The item the assistant bought is the one erasable
// field.
export const purchaseRecordedCodec = defineRecordCodec(
  'purchase.recorded',
  z.object({
    // the short ID
    purchase: z.string(),

    // with the attempt, ties the record to its submitting record
    actionID: z.string(),
    attempt: z.int(),

    // micros of the page's currency: the amount the assistant declared
    amountMicros: z.int(),
    currency: z.string(),

    // micros of the page's currency: the total the guest read, or null when it found none
    pageTotalMicros: z.int().nullable(),

    // USD micros: the amount the budget counts
    chargedMicros: z.int(),

    // the exchange rate and its date, null when the page is in USD
    rate: z.string().nullable(),

    // the site place the card was filled on
    merchant: z.string(),

    // 'lift', or the ID of the approval that let the purchase through
    approval: z.string(),

    // the card entry's fingerprint
    card: z.string(),
    repeats: z.enum(['monthly', 'yearly']).nullable(),
  }),
);

export const purchaseItemSchema = z.object({ item: z.string() });
