import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';
import { allowedBySchema, purchaseOriginSchema } from './allowed-by-schema';

// Written before the guest is asked to submit, so an attempt that a crash cut short with this
// record is an unconfirmed purchase. It holds each plain field that `purchase.recorded` takes, so
// the purchase that settles it needs no page.
export const purchaseSubmittingCodec = defineRecordCodec(
  'purchase.submitting',
  z.object({
    actionID: z.string(),
    attempt: z.int(),

    // the short ID that purchase.recorded will carry
    purchase: z.string(),

    // when the purchase was submitted, in milliseconds since the epoch
    submittedAt: z.int().exactOptional(),

    // micros of the page's currency: the amount the assistant declared
    amountMicros: z.int(),
    currency: z.string(),

    // micros of the page's currency: the total the guest read when the call was prepared, or null
    pageTotalMicros: z.int().nullable().exactOptional(),

    // USD micros: the estimate of what the purchase charges, or null when the rate source had no rate
    chargedMicros: z.int().nullable(),

    // the exchange rate and its date, null when the page is in USD
    rate: z.string().nullable(),
    merchant: z.string(),

    // what let the purchase through. A record written before this field holds `approval`: `lift`,
    // or the ID of the approval.
    allowedBy: allowedBySchema.exactOptional(),
    approval: z.string().exactOptional(),

    // where the purchase came from
    origin: purchaseOriginSchema.nullable().exactOptional(),

    // the card entry's fingerprint
    card: z.string(),
    repeats: z.enum(['monthly', 'yearly']).nullable(),
  }),
);
