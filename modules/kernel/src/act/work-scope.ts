import { z } from 'zod';

export const workScope = z.object({
  caller: z.string().min(1),
  requesterID: z.string().min(1).nullable(),
  audience: z.array(z.string().min(1)),
});
