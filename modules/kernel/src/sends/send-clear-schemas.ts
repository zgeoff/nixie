import { z } from 'zod';
import { RETRY_RULE } from './parse-retry-rule.ts';
import type { SendClears, SendEventKind } from './types.ts';

const timeMs = z.int();
const subject = z.object({ type: z.string(), id: z.string() });

export const sendClearSchemas = {
  'kernel.send-queued': z.object({
    actionID: z.string(),
    operation: z.string(),
    askedAtMs: timeMs.nullable(),
    approvedAtMs: timeMs.nullable(),
    uses: z.array(subject).exactOptional(),
    retry: RETRY_RULE.exactOptional(),
    whenUnknown: z.enum(['ask', 'fail']).exactOptional(),
    broughtBy: z.string().exactOptional(),
  }),
  'kernel.send-restored': z.object({ takenAtMs: timeMs }),
  'kernel.send-held': z.object({
    attempt: z.int(),
    isRefusal: z.boolean(),
    mayHaveChanged: z.literal(true).exactOptional(),
  }),
  'kernel.send-answered': z.object({
    choice: z.enum(['approve', 'retry']),
    hasGiven: z.boolean(),
    givenAtMs: timeMs.exactOptional(),
  }),
  'kernel.send-attempt-started': z.object({ attempt: z.int(), key: z.string() }),
  'kernel.send-retry-scheduled': z.object({ nextAtMs: timeMs, isRefusal: z.boolean() }),
  'kernel.send-unknown': z.object({
    attempts: z.int(),
    streak: z.int(),
    probeAtMs: timeMs.nullable(),
    reason: z
      .enum([
        'unknown-streak',
        'no-retry',
        'key-expired',
        'probe-unknown',
        'retries-exhausted',
        'intent-missing',
        'attempt-closed',
        'operation-gone',
        'refused',
        'restored',
      ])
      .nullable(),
  }),
  'kernel.send-working': z.object({ attempt: z.int(), lookAtMs: timeMs }),
  'kernel.send-probed': z.object({
    found: z.enum(['landed', 'missing', 'working', 'unknown']),
  }),
  'kernel.send-outcome': z.object({
    kind: z.enum(['done', 'failed', 'abandoned']),
    by: z.enum(['owner', 'forget', 'ruling', 'stop']).nullable(),
    confirmedBy: z.string().nullable(),
    mayHaveGone: z.literal(true).exactOptional(),
    tooLate: z.literal(true).exactOptional(),
    foundDigest: z.string().exactOptional(),
  }),
} satisfies { readonly [Kind in SendEventKind]: z.ZodType<SendClears[Kind]> };
