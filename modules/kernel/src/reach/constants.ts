import { z } from 'zod';

export const REACH_RULED = 'kernel.reach-ruled';

export const REACH_RULED_CLEAR = z.object({
  work: z.string(),
  ruling: z.enum(['allow', 'ask', 'deny']),
  place: z.string(),
});

// How long a ruling stands before the rules are asked again.
export const RULING_STANDS_MS = 60_000;
