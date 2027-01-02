import { parseStored } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { SPENDING_KINDS } from '../constants.ts';

const inference = z
  .object({
    connectionID: z.string(),
    provider: z.string(),
    model: z.string(),
    purpose: z.string(),
    priceBasis: z.string(),
  })
  .nullable();

const charged = z.object({
  inference,
  tool: z.string(),
  key: z.string(),

  // In the user's zone, as the charge was made.
  date: z.iso.date(),

  // null for an unknown price.
  micros: z.int().nonnegative().nullable(),
});

const credited = z.object({ tool: z.string(), key: z.string() });
const priced = credited.extend({ micros: z.int().nonnegative() });

const requested = z.object({
  inference,
  date: z.iso.date(),
  provider: z.string(),
  model: z.string(),

  // null for a request that nixie knows no price for.
  micros: z.int().nonnegative().nullable(),
});

const rateRead = z.object({
  currency: z.string(),

  // What one unit of the currency cost, on the date that the site gave.
  dollars: z.string(),
  date: z.iso.date(),
});

type SpendingClear =
  | { readonly kind: typeof SPENDING_KINDS.priced; readonly clear: z.infer<typeof priced> }
  | { readonly kind: typeof SPENDING_KINDS.rateRead; readonly clear: z.infer<typeof rateRead> }
  | { readonly kind: typeof SPENDING_KINDS.charged; readonly clear: z.infer<typeof charged> }
  | { readonly kind: typeof SPENDING_KINDS.credited; readonly clear: z.infer<typeof credited> }
  | { readonly kind: typeof SPENDING_KINDS.requested; readonly clear: z.infer<typeof requested> };

// The one reader of what the events of spending keep in the clear.
export function parseSpendingClear(kind: string, clear: unknown): SpendingClear {
  return match(kind)
    .returnType<SpendingClear>()
    .with(SPENDING_KINDS.charged, (named) => ({
      kind: named,
      clear: parseStored(named, charged, clear),
    }))
    .with(SPENDING_KINDS.priced, (named) => ({
      kind: named,
      clear: parseStored(named, priced, clear),
    }))
    .with(SPENDING_KINDS.credited, (named) => ({
      kind: named,
      clear: parseStored(named, credited, clear),
    }))
    .with(SPENDING_KINDS.requested, (named) => ({
      kind: named,
      clear: parseStored(named, requested, clear),
    }))
    .with(SPENDING_KINDS.rateRead, (named) => ({
      kind: named,
      clear: parseStored(named, rateRead, clear),
    }))
    .otherwise(() => {
      throw new Error(`${kind} is not a spending event kind`);
    });
}
