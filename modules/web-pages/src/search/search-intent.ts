import { z } from 'zod';

const subject = z.object({ type: z.string(), id: z.string() });
const cause = z.array(subject);

export const searchIntent = z.object({
  query: z.string(),
  limit: z.int(),
  sites: z.array(z.string()),
  freshness: z.enum(['day', 'week', 'month']).nullable(),
  cause,
  transcriptID: z.string(),
  actionID: z.string(),
});

export type SearchIntent = z.output<typeof searchIntent>;
