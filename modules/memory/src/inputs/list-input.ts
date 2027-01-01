import { whoseInput } from '@heynixie/versions';
import { z } from 'zod';

export const listInput = z.strictObject({
  state: z
    .enum(['active', 'retired', 'forgotten', 'new', 'ending'])
    .describe(
      'Which items to list. new is what was first saved in the last 7 days, and ending what ends in the next 30.',
    ),
  whose: whoseInput.optional(),
  includeInventory: z
    .boolean()
    .optional()
    .describe(
      'Set true to list, count and fingerprint only the caller’s own items across all pages. The user owns every item. An agent owns only what it made. For a checked forget, request active and retired separately without whose.',
    ),
  includeHistory: z.boolean().optional().describe('true adds every earlier version of each item.'),
  after: z
    .string()
    .regex(/^\d{1,15}\.[\w-]{1,64}$/u, { error: 'set after to the after value of the page before' })
    .optional()
    .describe('The after value of the page before. Leave it out for the first page.'),
});

export type ListInput = z.infer<typeof listInput>;
