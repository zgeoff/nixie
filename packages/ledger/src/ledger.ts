import type { Space } from '@heynixie/core';
import { feature, operation } from '@heynixie/core';
import { z } from 'zod';

export const ledgerEntry = z.object({
  id: z.string(),
  memo: z.string(),
  amount: z.number().int().positive(),
});

export type LedgerEntry = z.output<typeof ledgerEntry>;

export type LedgerPosting = Omit<LedgerEntry, 'id'>;

const recordInput = z.object({ memo: z.string().min(1), amount: z.number().int().positive() });
const listInput = z.object({});
const entries = z.array(ledgerEntry);

export function ledger(space: Space) {
  const book = feature('ledger', 'Record and list bookkeeping entries', {
    record: operation({
      help: 'Record a bookkeeping entry by hand; amount is in whole units',
      example: { memo: 'Seed trays', amount: 12 },
      input: recordInput,
      output: ledgerEntry,
      run: (input, ctx) => space.putOnce(ctx.attempt, { id: ctx.attempt, ...input }),
    }),
    list: operation({
      help: 'List every bookkeeping entry',
      example: {},
      input: listInput,
      output: entries,
      run: () => space.list(ledgerEntry),
    }),
  });

  return Object.assign(book, {
    putOnce: (key: string, posting: LedgerPosting): Promise<LedgerEntry> =>
      space.putOnce(key, { id: key, ...posting }),
  });
}
