import { z } from 'zod';

export const searchInput = z.strictObject({
  query: z
    .string()
    .trim()
    .min(1)
    .describe('The words to search for, such as "tide times harbour".'),
  limit: z
    .int()
    .min(1)
    .max(25)
    .exactOptional()
    .describe('The most hits to return, from 1 to 25. Leave it out for 10.'),
  sites: z
    .array(z.string().min(1))
    .exactOptional()
    .describe(
      'Domains to keep the hits to, such as ["example.org"]. Leave it out to search every site.',
    ),
  freshness: z
    .enum(['day', 'week', 'month'])
    .exactOptional()
    .describe(
      'Keeps the hits to pages made or changed within the last day, week or month. Leave it out for pages of any age.',
    ),
});

export type SearchCall = z.output<typeof searchInput>;
