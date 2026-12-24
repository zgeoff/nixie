import { z } from 'zod';

// A control as the saved view shows it. The guest refuses an act on one that now reads differently.
export const expectedControl = z.strictObject({
  role: z.string(),
  name: z.string(),
  address: z.string().nullable(),
});
