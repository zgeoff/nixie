import { z } from 'zod';
import { summarySchema } from './summary-schema.ts';

export const findOutput = z.object({
  items: z.array(summarySchema),
  next: z.string().nullable(),
});

export type FindOutput = z.infer<typeof findOutput>;
