import { z } from 'zod';
import { fileRefusalSchema } from './file-refusal-schema.ts';

export const sendRefusal = z.union([
  z.object({
    kind: z.enum([
      'not-found',
      'unavailable',
      'own-thread',
      'wait-without-check',
      'wait-without-recipient',
      'wait-cycle',
      'wait-withheld',
    ]),
  }),
  fileRefusalSchema,
]);

export type SendRefusal = z.infer<typeof sendRefusal>;
