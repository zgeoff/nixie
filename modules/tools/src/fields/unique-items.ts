import type { z } from 'zod';

// An array whose items differ from each other, which the derived schema states as uniqueItems.
export function uniqueItems<TSchema extends z.ZodArray>(schema: TSchema): TSchema {
  return schema
    .superRefine((items, context) => {
      const seen = new Map<string, number>();

      for (const [index, item] of items.entries()) {
        const key = JSON.stringify(sortKeys(item));
        const first = seen.get(key);

        if (first !== undefined) {
          context.addIssue({
            code: 'custom',
            message: 'the array holds the same item twice',
            params: { rule: 'uniqueItems', first, second: index },
          });

          return;
        }

        seen.set(key, index);
      }
    })
    .meta({ uniqueItems: true });
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((entry) => sortKeys(entry));
  }

  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(
      Object.entries(value)
        .toSorted(([left], [right]) => left.localeCompare(right))
        .map(([key, child]) => [key, sortKeys(child)]),
    );
  }

  return value;
}
