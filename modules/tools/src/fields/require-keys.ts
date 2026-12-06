import type { z } from 'zod';

type Match = 'anyOf' | 'oneOf';

// An object that must hold some of the named keys: `oneOf` takes exactly one of them, `anyOf` at
// least one. The derived schema states it as a list of `required` branches.
export function requireKeys<TSchema extends z.ZodType>(
  schema: TSchema,
  match: Match,
  names: readonly string[],
): TSchema {
  return schema
    .superRefine((value, context) => {
      const held = names.filter(
        (name) => typeof value === 'object' && value !== null && Object.hasOwn(value, name),
      );

      const isValid = match === 'oneOf' ? held.length === 1 : held.length > 0;

      if (!isValid) {
        context.addIssue({
          code: 'custom',
          message: 'the object holds the wrong keys',
          params: { rule: match, names: [...names], held: held.length },
        });
      }
    })
    .meta({ [match]: names.map((name) => ({ required: [name] })) });
}

// An object that must not hold all the named keys together. The derived schema states it as a `not`
// of their `required`.
export function forbidKeys<TSchema extends z.ZodType>(
  schema: TSchema,
  names: readonly string[],
): TSchema {
  return schema
    .superRefine((value, context) => {
      const isHeld =
        typeof value === 'object' &&
        value !== null &&
        names.every((name) => Object.hasOwn(value, name));

      if (isHeld) {
        context.addIssue({
          code: 'custom',
          message: 'the object holds keys that exclude each other',
          params: { rule: 'not' },
        });
      }
    })
    .meta({ not: { required: [...names] } });
}
