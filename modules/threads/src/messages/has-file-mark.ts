import { isRecord } from '@zgeoff/std';

// Whether a JSON Schema marks a stored file anywhere inside it, its named definitions included. Data
// a schema carries, such as a default, marks nothing.
export function hasFileMark(schema: unknown): boolean {
  return (
    isRecord(schema) &&
    (schema['field'] === 'file' || collectParts(schema).some((part) => hasFileMark(part)))
  );
}

const PART_KEYWORDS = ['items', 'additionalProperties', 'propertyNames'] as const;
const LIST_KEYWORDS = ['prefixItems', 'anyOf', 'oneOf', 'allOf'] as const;
const MAP_KEYWORDS = ['properties', 'patternProperties', '$defs'] as const;

function collectParts(schema: Readonly<Record<string, unknown>>): readonly unknown[] {
  const lists = LIST_KEYWORDS.map((keyword) => schema[keyword]);
  const maps = MAP_KEYWORDS.map((keyword) => schema[keyword]);

  return [
    ...PART_KEYWORDS.map((keyword) => schema[keyword]),
    ...lists.flatMap((list): readonly unknown[] => (Array.isArray(list) ? list : [])),
    ...maps.flatMap((map) => (isRecord(map) ? Object.values(map) : [])),
  ];
}
