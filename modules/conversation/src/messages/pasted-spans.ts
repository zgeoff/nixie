import { z } from 'zod';

export const pastedSpans = z
  .array(
    z.strictObject({
      start: z.int().nonnegative(),
      end: z.int().nonnegative(),
      source: z.enum(['pasted', 'dropped']),
    }),
  )
  .max(1000);
