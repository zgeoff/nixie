import { z } from 'zod';

export const forgetRefusal = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('already-forgotten') }),
  z.object({ kind: z.literal('not-found') }),
]);

export type ForgetRefusal = z.infer<typeof forgetRefusal>;
