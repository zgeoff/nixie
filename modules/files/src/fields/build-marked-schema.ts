import { fieldMarks } from '@heynixie/kernel';
import { z } from 'zod';

// The JSON Schema that marks a value's fields, and the Zod schema each of its nodes came from, which
// alone knows a check that no JSON Schema shows, such as a refine().
export interface MarkedSchema {
  readonly root: unknown;
  readonly sources: readonly z.core.$ZodType[];
}

// The key of a node that holds its place in the sources.
export const SOURCE_KEY = 'source';

export function buildMarkedSchema(schema: z.ZodType): MarkedSchema {
  const sources: z.core.$ZodType[] = [];

  const root = z.toJSONSchema(schema, {
    unrepresentable: 'any',
    metadata: fieldMarks,
    override: (made) => {
      made.jsonSchema[SOURCE_KEY] = sources.push(made.zodSchema) - 1;
    },
  });

  return { root, sources };
}
