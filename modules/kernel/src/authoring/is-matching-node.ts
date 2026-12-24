import { getSchemaFit } from './get-schema-fit.ts';
import type { SchemaMatch } from './get-schema-fit.ts';

// true when the value could be what the schema node describes, following references into the root.
// The schema false matches nothing.
export function isMatchingNode(schema: unknown, value: unknown, match: SchemaMatch): boolean {
  return getSchemaFit(schema, value, match) !== 'no';
}
