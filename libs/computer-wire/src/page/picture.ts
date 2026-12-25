import { z } from 'zod';

export const picture = z.strictObject({
  base64: z.string(),
  width: z.number().int(),
  height: z.number().int(),
});
