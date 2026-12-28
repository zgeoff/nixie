import { z } from 'zod';
import { returnOnSchema } from './return-on-schema.ts';

export const createOutput = z.object({
  threadID: z.string(),
  startMessageID: z.string(),
  returnOn: returnOnSchema,
});
