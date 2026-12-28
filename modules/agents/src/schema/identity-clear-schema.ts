import { z } from 'zod';

// The fields of a registration that outlive its words: they hold only IDs. The original agent has no
// lifetime, because its actor is installed and never retires.
export const identityClearSchema = z.object({
  actorID: z.string(),
  isOriginal: z.boolean(),
  clonedFrom: z.string().nullable(),
  lifetimeID: z.string().nullable(),
});

// The new lifetime that a restore, or an edit that narrows a grant, adds to its event, which also
// outlives the words. Other edits add none.
export const replacedLifetimeSchema = z.object({ lifetimeID: z.string().optional() });
