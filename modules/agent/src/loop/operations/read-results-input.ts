import { field } from '@heynixie/kernel';
import { z } from 'zod';

export type ReadResultsInput = z.infer<typeof readResultsInput>;

export const readResultsInput = z.strictObject({
  query: z
    .string()
    .max(200)
    .regex(/\S/u, 'a query needs at least one word')
    .exactOptional()
    .describe(
      'Words every result must hold, such as "invoice total", in any case. Leave it out to list every result.',
    ),
  actionID: field
    .id('kernel.action')
    .exactOptional()
    .describe(
      'One result to read whole, such as one whose isCut is true. Pass it alone, or with after to read its next page.',
    ),
  after: z
    .string()
    .regex(/^m?\d{1,15}$/u)
    .exactOptional()
    .describe(
      'The next value of the page before, with the same other fields. Leave it out for the first page.',
    ),
  limit: z
    .int()
    .min(1)
    .max(50)
    .exactOptional()
    .describe('The most results a page lists, from 1 to 50. Leave it out for 20.'),
});
