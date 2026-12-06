import { z } from 'zod';

// A number with no fraction, of any size that a JSON number holds. Zod's own integer stops at the
// safe-integer bounds, which the derived schema would then have to state. This one states only the
// type, so the schema and the check accept the same values.
export function wholeNumber(): z.ZodNumber {
  return z
    .number()
    .superRefine((value, context) => {
      if (!Number.isInteger(value)) {
        context.addIssue({ code: 'invalid_type', expected: 'int', input: value });
      }
    })
    .meta({ type: 'integer' });
}
