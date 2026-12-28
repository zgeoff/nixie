import { z } from 'zod';

export const findInput = z.object({
  query: z.string().optional().describe('Words from the subject. Leave it out to list them all.'),
  cursor: z.string().optional().describe('The next value of the page before.'),
  originThreadID: z.string().optional().describe('Only the threads started from this one.'),
});

export type FindInput = z.infer<typeof findInput>;
