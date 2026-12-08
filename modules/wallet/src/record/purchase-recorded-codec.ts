import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';
import { allowedBySchema, purchaseOriginSchema } from './allowed-by-schema';

// One purchase for each wallet.pay that clicks submit. Every amount sits in a plain field, which a
// forget leaves, because the spending view needs them. The item the assistant bought is the one
// erasable field.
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

    // micros of the page's currency: the total the guest read last, or null when it found none
    pageTotalMicros: z.int().nullable(),

    // USD micros: the estimate of what the purchase charged, or null when the rate source had no
    // rate
    chargedMicros: z.int().nullable(),

    // the exchange rate and its date, null when the page is in USD
    rate: z.string().nullable(),

    // the site place the card was filled on
    merchant: z.string(),

    // when the purchase was submitted, in milliseconds since the epoch; a record without it is
    // dated by its own time
    submittedAt: z.int().exactOptional(),

    // unconfirmed when nixie could not tell whether the money left; a record without it is paid
    status: z.enum(['paid', 'unconfirmed']).exactOptional(),

    // what let the purchase through. A record written before this field holds `approval`: `lift`,
    // or the ID of the approval.
    allowedBy: allowedBySchema.exactOptional(),
    approval: z.string().exactOptional(),

    // where the purchase came from; absent in a record written before the origin was kept
    origin: purchaseOriginSchema.nullable().exactOptional(),

    // the card entry's fingerprint
    card: z.string(),
    repeats: z.enum(['monthly', 'yearly']).nullable(),
  }),
);

export const purchaseItemSchema = z.object({ item: z.string() });
