import { field } from '@heynixie/kernel';
import { z } from 'zod';

// Why nixie calls no tool of a server for now.
export const unavailableSchema = z.object({
  kind: z.literal('unavailable'),
  why: z.enum(['needs-sign-in', 'unreachable']),
  nextTryAtMs: field.time().nullable(),
});
