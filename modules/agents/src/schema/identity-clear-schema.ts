import { z } from 'zod';

// The fields of a registration that outlive its words: they hold only IDs. The original agent has no
// lifetime, because its actor is installed and never retires.
export const identityClearSchema = z.object({
  actorID: z.string(),
  isOriginal: z.boolean(),
  clonedFrom: z.string().nullable(),
  lifetimeID: z.string().nullable(),
});

// What a restore adds to its event, which also outlives the words.
export const restoreClearSchema = z.object({ lifetimeID: z.string() });
