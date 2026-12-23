// Keywords whose value is data a value may hold, never a schema, so nothing under them is a field.
export const DATA_KEYWORDS: ReadonlySet<string> = new Set(['const', 'enum', 'default', 'examples']);

// Keywords whose value maps names to schemas, so a name under them is never a keyword.
export const SCHEMA_MAP_KEYWORDS: ReadonlySet<string> = new Set([
  'properties',
  'patternProperties',
  '$defs',
  'definitions',
  'dependentSchemas',
]);
