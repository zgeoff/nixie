import { whoseInput } from '@heynixie/versions';
import { z } from 'zod';
import { afterField } from './recall-input.ts';

export const listUnusedInput = z.strictObject({
  days: z
    .int()
    .min(1)
    .max(3650, { error: 'set days to a whole number from 1 to 3650' })
    .describe('How many days an item went without coming up, such as 60.'),
  whose: whoseInput.optional(),
  after: afterField,
});

export type ListUnusedInput = z.infer<typeof listUnusedInput>;
