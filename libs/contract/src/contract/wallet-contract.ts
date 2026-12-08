import { z } from 'zod';
import { featureOffErrors } from './feature-off-errors';
import { signedIn } from './signed-in';

const walletProcedure = signedIn.errors(featureOffErrors);

const spendingCardSchema = z.object({
  shortID: z.string().nullable(),
  label: z.string(),
  spent: z.string(),
});

const spendingMerchantSchema = z.object({
  merchant: z.string(),
  spent: z.string(),
  purchases: z.int().nonnegative(),
});

// Every amount named `spent` or `charged` is an estimate in US dollars, as a decimal string: the
// page's total at the day's reference rate, plus the conversion margin for a page in another
// currency.
const spendingSchema = z.object({
  // every card the vault holds, 0.00 included, then one row with a null short ID for forgotten cards
  cards: z.array(spendingCardSchema),

  // highest `spent` first
  merchants: z.array(spendingMerchantSchema),

  // purchases this month with a null `charged`, which no `spent` counts
  unpriced: z.int().nonnegative(),
});

const ruleAllowanceSchema = z.object({
  kind: z.literal('rule'),
  rule: z.string(),
  revision: z.int(),
});

const approvalAllowanceSchema = z.object({ kind: z.literal('approval'), approval: z.string() });

// only a purchase recorded before rules stopped carrying a lift
const liftAllowanceSchema = z.object({ kind: z.literal('lift') });

const allowedBySchema = z.discriminatedUnion('kind', [
  ruleAllowanceSchema,
  approvalAllowanceSchema,
  liftAllowanceSchema,
]);

const conversationOriginSchema = z.object({ kind: z.literal('conversation') });
const taskOriginSchema = z.object({ kind: z.literal('task'), task: z.string() });
const originSchema = z.discriminatedUnion('kind', [conversationOriginSchema, taskOriginSchema]);

const listedPurchaseSchema = z.object({
  shortID: z.string(),

  // when the purchase was submitted, as an ISO 8601 time
  at: z.string(),
  merchant: z.string(),

  // unconfirmed: nixie could not tell whether the money left. not_charged: the user marked it as
  // never charged.
  status: z.enum(['paid', 'unconfirmed', 'not_charged']),
  item: z.string(),
  charged: z.string().nullable(),

  // the total the guest read, with the checkout's own currency code, such as `42.50 AUD`
  pageTotal: z.string().nullable(),

  // null for a card the vault forgot
  card: z.string().nullable(),
  repeats: z.enum(['monthly', 'yearly']).nullable(),
  allowedBy: allowedBySchema,

  // null for a record written before the origin was kept
  origin: originSchema.nullable(),
});

const monthPattern = /^\d{4}-(?:0[1-9]|1[0-2])$/u;

const purchasePageSchema = z.object({
  purchases: z.array(listedPurchaseSchema),
  next: z.string().nullable(),
});

export const walletContract = {
  // What nixie spent in a month: per card, and per merchant
  spending: walletProcedure
    .input(z.object({ month: z.string().regex(monthPattern) }))
    .output(spendingSchema),

  // The purchases, newest first. `before` is the short ID of the last purchase of the page before.
  purchases: walletProcedure
    .input(z.object({ before: z.string().nullable() }))
    .output(purchasePageSchema),

  // Marks an unconfirmed purchase that the user's bank never charged, so no total counts it
  markNotCharged: walletProcedure
    .errors({
      UNKNOWN_PURCHASE: { message: 'No purchase has this ID', status: 404 },
      NOT_UNCONFIRMED: { message: 'Only an unconfirmed purchase can be marked', status: 409 },
    })
    .input(z.object({ purchase: z.string() }))
    .output(z.object({})),
};
