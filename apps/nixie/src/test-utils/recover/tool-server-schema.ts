import { z } from 'zod';

export const toolServerSchema = z.object({
  name: z.string(),
  url: z.string(),
  about: z.string(),
  clientID: z.string(),
  scopes: z.array(z.string()),
});
