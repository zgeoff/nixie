import { z } from 'zod';
import { fileRefusalSchema } from './file-refusal-schema.ts';

export const createRefusal = z.union([
  z.object({
    kind: z.enum([
      'unavailable',
      'unknown-agent',
      'unknown-model',
      'unknown-tool',
      'conflicting',
      'not-found',
    ]),
  }),
  fileRefusalSchema,
]);

export type CreateRefusal = z.infer<typeof createRefusal>;
