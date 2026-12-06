import { z } from 'zod';

// A flag that only takes true. Leaving it out is how a call says false, and the derived schema
// states the one value as `enum`.
export function trueOnly(): z.ZodPipe<z.ZodBoolean, z.ZodLiteral<true>> {
  return z
    .boolean()
    .pipe(z.literal(true))
    .meta({ enum: [true] });
}
