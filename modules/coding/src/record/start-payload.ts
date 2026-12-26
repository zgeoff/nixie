import { z } from 'zod';

export const startPayload = z.object({
  name: z.string(),
  brief: z.string(),
  repo: z.object({ url: z.string(), ref: z.string() }),
});
