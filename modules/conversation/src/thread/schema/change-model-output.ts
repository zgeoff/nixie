import { z } from 'zod';

export const changeModelOutput = z.object({
  model: z.string(),
  effective: z.literal('next-turn'),
});
