import { z } from 'zod';

// Offsets count UTF-16 code units, as JavaScript string indices do. Only a voice call writes
// `dictated`: the text is a speech transcript. A record of an older release can hold `unknown`.
export const spanSchema = z.object({
  end: z.int().nonnegative(),
  source: z.enum(['typed', 'pasted', 'dropped', 'dictated', 'unknown']),
  start: z.int().nonnegative(),
});

// An older client labels a span it could not place `unknown`, which now reads as typed.
const sentSourceSchema = z
  .enum(['typed', 'pasted', 'dropped'])
  .or(z.literal('unknown').transform(() => 'typed' as const));

// The span of a message that a client sends, which can never be dictated.
export const sentSpanSchema = z.object({
  end: z.int().nonnegative(),
  source: sentSourceSchema,
  start: z.int().nonnegative(),
});
