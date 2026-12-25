import { z } from 'zod';

const cause = z.array(z.object({ type: z.string(), id: z.string() }));

const view = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('part'), part: z.int() }),
  z.object({ kind: z.literal('find'), query: z.string() }),
]);

const address = z.object({
  href: z.string(),
  host: z.string(),
  site: z.string(),
  origins: z.array(z.string()),
});

// What an attempt fetches, and what its record needs to know the transcript again.
export const fetchIntent = z.object({
  // the text that the call gave, or the URL behind its link, with no user name and no password
  asked: z.string(),

  // Whether the user typed the address with the login that asked leaves out, which the text alone can
  // no longer show. Absent for an address that held none.
  wasTypedWithLogin: z.boolean().exactOptional(),

  // The addresses that the rules judged, in the order that nixie tries them.
  addresses: z.array(address).min(1),
  view,
  cause,
  transcriptID: z.string(),
  actionID: z.string(),
});

export type FetchIntent = z.output<typeof fetchIntent>;
