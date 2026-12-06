import { z } from 'zod';
import { countCodePoints } from '../schema/count-code-points';

interface TextLimits {
  readonly minLength?: number;
  readonly maxLength?: number;
}

// A string with a length limit in code points, which is what a JSON Schema limit counts. Zod's own
// limit counts UTF-16 units, so a character outside the basic plane would count twice.
export function boundedText(limits: TextLimits): z.ZodString {
  return z
    .string()
    .superRefine((text, context) => {
      const length = countCodePoints(text);

      if (limits.minLength !== undefined && length < limits.minLength) {
        context.addIssue({
          code: 'too_small',
          origin: 'string',
          minimum: limits.minLength,
          inclusive: true,
          input: text,
        });
      }

      if (limits.maxLength !== undefined && length > limits.maxLength) {
        context.addIssue({
          code: 'too_big',
          origin: 'string',
          maximum: limits.maxLength,
          inclusive: true,
          input: text,
        });
      }
    })
    .meta({ ...limits });
}
