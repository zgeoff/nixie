import { z } from 'zod';

const cause = z.array(z.object({ type: z.string(), id: z.string() }));

const view = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('part'), part: z.int() }),
  z.object({ kind: z.literal('find'), query: z.string() }),
]);

// What an attempt fetches, and what its record needs to know the transcript again.
export const fetchIntent = z.object({
  asked: z.string(),
  view,
  cause,
  transcriptID: z.string(),
  actionID: z.string(),
});

export type FetchIntent = z.output<typeof fetchIntent>;
