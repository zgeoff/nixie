import { z } from 'zod';

const readyPart = z.strictObject({
  part: z.string(),
  isReady: z.literal(true),
  note: z.string().optional(),
});

const failingPart = z.strictObject({
  part: z.string(),
  isReady: z.literal(false),
  reason: z.string(),
});

const anyPart = z.discriminatedUnion('isReady', [readyPart, failingPart]);

export const healthReportSchema = z.strictObject({
  status: z.enum(['ready', 'degraded', 'unready']),
  parts: z.array(anyPart),
});
