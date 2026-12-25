import { z } from 'zod';

export const warningOutput = z.object({
  warning: z.string().nullable().describe('What to tell the user of the key, or null.'),
});
