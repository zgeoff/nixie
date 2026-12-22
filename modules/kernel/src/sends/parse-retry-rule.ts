import { z } from 'zod';
import type { RetryRule } from '../types.ts';
import type { SendRow } from './types.ts';

export const RETRY_RULE: z.ZodType<RetryRule> = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('never') }),
  z.object({ kind: z.literal('with-key'), windowMs: z.number() }),
  z.object({ kind: z.literal('repeatable') }),
]);

// The rule the send was queued with, or null for a send that kept none.
export function parseRetryRule(row: Pick<SendRow, 'retry'>): RetryRule | null {
  return row.retry === null ? null : RETRY_RULE.parse(JSON.parse(row.retry));
}
