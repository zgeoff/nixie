import { isRecord } from '@zgeoff/std';

const PART_KEYWORDS = [
  'items',
  'additionalItems',
  'unevaluatedItems',
  'contains',
  'additionalProperties',
  'unevaluatedProperties',
  'propertyNames',
  'not',
  'if',
  'then',
  'else',
] as const;

const LIST_KEYWORDS = ['items', 'prefixItems', 'anyOf', 'oneOf', 'allOf'] as const;

const MAP_KEYWORDS = [
  'properties',
  'patternProperties',
  'dependentSchemas',
  'dependencies',
  '$defs',
  'definitions',
] as const;

// The schemas directly inside a JSON Schema, its named definitions included. Data a schema carries,
// such as a default, is no part.
export function collectSchemaParts(schema: Readonly<Record<string, unknown>>): readonly unknown[] {
  const lists = LIST_KEYWORDS.map((keyword) => schema[keyword]);
  const maps = MAP_KEYWORDS.map((keyword) => schema[keyword]);

  return [
    ...PART_KEYWORDS.map((keyword) => schema[keyword]),
    ...lists.flatMap((list): readonly unknown[] => (Array.isArray(list) ? list : [])),
    ...maps.flatMap((map) => (isRecord(map) ? Object.values(map) : [])),
  ];
}
