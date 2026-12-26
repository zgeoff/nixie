import { z } from 'zod';

export const listRemindersInput = z.strictObject({
  after: z
    .int()
    .describe(
      'The next of the page before, to read the page after it. Leave it out for the first page.',
    )
    .exactOptional(),
});
