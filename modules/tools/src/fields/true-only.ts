import { z } from 'zod';

// A flag that only takes true. Leaving it out is how a call says false, and the derived schema
// states the one value as `enum`.
export function trueOnly(): z.ZodBoolean {
  return z
    .boolean()
    .superRefine((flag, context) => {
      if (!flag) {
        context.addIssue({ code: 'invalid_value', values: [true], input: flag });
      }
    })
    .meta({ enum: [true] });
}
