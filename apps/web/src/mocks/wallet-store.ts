import { Collection } from '@msw/data';
import { z } from 'zod';

const ruleAllowance = z.object({ kind: z.literal('rule'), rule: z.string(), revision: z.number() });
const approvalAllowance = z.object({ kind: z.literal('approval'), approval: z.string() });
const liftAllowance = z.object({ kind: z.literal('lift') });
const allowedBy = z.discriminatedUnion('kind', [ruleAllowance, approvalAllowance, liftAllowance]);
const conversationOrigin = z.object({ kind: z.literal('conversation') });
const taskOrigin = z.object({ kind: z.literal('task'), task: z.string() });
const origin = z.discriminatedUnion('kind', [conversationOrigin, taskOrigin]);

// The purchases of the mock wallet, newest first by `at`. A test seeds them, and the mock sums the
// spending from them.
const purchases = new Collection({
  schema: z.object({
    shortID: z.string(),
    at: z.string(),
    merchant: z.string(),
    status: z.enum(['paid', 'unconfirmed', 'not_charged']).default('paid'),
    item: z.string(),
    charged: z.string().nullable().default(null),
    pageTotal: z.string().nullable().default(null),
    card: z.string().nullable().default(null),
    repeats: z.enum(['monthly', 'yearly']).nullable().default(null),
    allowedBy: allowedBy.default({ kind: 'rule', rule: 'allow-spending', revision: 1 }),
    origin: origin.nullable().default(null),
  }),
});

export const walletStore = {
  purchases,
  reset: (): void => {
    purchases.clear();
  },
};
