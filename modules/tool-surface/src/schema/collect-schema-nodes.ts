import type { SchemaNode } from '@heynixie/agent';
import { isRecord } from '@zgeoff/std';
import { DATA_KEYWORDS, SCHEMA_MAP_KEYWORDS } from './constants.ts';

// Every schema node in the value, the value's own included.
export function collectSchemaNodes(value: unknown): readonly SchemaNode[] {
  if (Array.isArray(value)) {
    return value.flatMap((item: unknown) => collectSchemaNodes(item));
  }

  if (!isRecord(value)) {
    return [];
  }

  return [value, ...collectChildValues(value).flatMap((child) => collectSchemaNodes(child))];
}

// The values under a schema node that may hold schemas: each schema a name maps to, and each other
// keyword's value, but never the data under a data keyword.
function collectChildValues(node: SchemaNode): readonly unknown[] {
  return Object.entries(node).flatMap(([key, child]): unknown[] => {
    if (DATA_KEYWORDS.has(key)) {
      return [];
    }

    return SCHEMA_MAP_KEYWORDS.has(key) && isRecord(child) ? Object.values(child) : [child];
  });
}
