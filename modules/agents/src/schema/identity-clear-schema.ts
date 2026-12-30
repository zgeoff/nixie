import { z } from 'zod';

// Keep the identity and grant references if the profile's words are erased.
export const identityClearSchema = z.object({
  actorID: z.string(),
  isOriginal: z.boolean(),
  clonedFrom: z.string().nullable(),
  lifetimeID: z.string().nullable(),
});

// Only an edit that narrows the grant replaces the lifetime.
export const replacedLifetimeSchema = z.object({ lifetimeID: z.string().optional() });
