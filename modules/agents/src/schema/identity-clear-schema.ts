import { z } from 'zod';

// The fields of a registration that outlive its words: they hold only IDs.
export const identityClearSchema = z.object({
  actorID: z.string(),
  isOriginal: z.boolean(),
  clonedFrom: z.string().nullable(),
});
