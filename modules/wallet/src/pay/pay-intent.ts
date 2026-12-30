import { z } from 'zod';
import { cardControls } from './card-controls.ts';

const subject = z.object({ type: z.string(), id: z.string() });

// Which card goes into which page, for how much, and never a part of the card or what you buy.
export const payIntent = z.object({
  purchaseID: z.string(),
  itemID: z.string(),
  actionID: z.string(),
  threadID: z.string().nullable(),
  viewID: z.string(),
  submit: z.string(),
  card: cardControls.exactOptional(),
  amount: z.object({ value: z.string(), currency: z.string() }),
  entryID: z.string(),

  // The card as it was approved. Another version is typed nowhere.
  version: z.int(),
  desktop: subject,
  shop: z.string(),
  amountMicros: z.int(),
  pageTotalMicros: z.int().nullable(),
  chargedMicros: z.int().nullable(),
  rate: z.object({ dollars: z.string(), date: z.string() }).nullable(),
  repeats: z.enum(['monthly', 'yearly']).nullable(),
  allowedBy: z.enum(['approval', 'rule']),

  // where the call stands in the log, against an equal payment that turned unconfirmed since
  startedSeq: z.int(),
});

export type PayIntent = z.infer<typeof payIntent>;
