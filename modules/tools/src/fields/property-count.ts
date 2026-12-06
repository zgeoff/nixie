import type { z } from 'zod';

interface PropertyLimits {
  readonly min?: number;
  readonly max?: number;
}

// An object with a limit on how many properties it holds, which the derived schema states as
// minProperties and maxProperties.
export function propertyCount<TSchema extends z.ZodType>(
  schema: TSchema,
  limits: PropertyLimits,
): TSchema {
  return schema
    .superRefine((value, context) => {
      const count = typeof value === 'object' && value !== null ? Object.keys(value).length : 0;

      if (limits.min !== undefined && count < limits.min) {
        context.addIssue({
          code: 'custom',
          message: 'the object holds too few properties',
          params: { rule: 'minProperties', limit: limits.min },
        });
      }

      if (limits.max !== undefined && count > limits.max) {
        context.addIssue({
          code: 'custom',
          message: 'the object holds too many properties',
          params: { rule: 'maxProperties', limit: limits.max },
        });
      }
    })
    .meta({
      ...(limits.min === undefined ? {} : { minProperties: limits.min }),
      ...(limits.max === undefined ? {} : { maxProperties: limits.max }),
    });
}
