import type { JsonObject, JsonValue } from '@heynixie/kernel';
import { isRecord } from '@zgeoff/std';
import type { SchemaNode } from '../types.ts';

// The input schema the model reads: the operation's schema without zod's bookkeeping, with each
// time field taking text in the user's zone and each subject field taking a short ID.
export function buildModelSchema(schema: SchemaNode): JsonObject {
  return buildCleanObject(schema);
}

// Keys zod writes for nixie's own use, which the model never needs.
const BOOKKEEPING_KEYS: ReadonlySet<string> = new Set([
  '$schema',
  'field',
  'subjectType',
  'mediaTypes',
  'maxBytes',
  'isShown',
]);

function buildCleanObject(node: SchemaNode): JsonObject {
  if (node['field'] === 'time') {
    return buildTimeField(node);
  }

  if (node['field'] === 'subject') {
    return buildSubjectField(node);
  }

  const entries = Object.entries(node).flatMap(([key, value]): [string, JsonValue][] => {
    if (BOOKKEEPING_KEYS.has(key) || isSafeIntegerBound(key, value)) {
      return [];
    }

    // The keys of a properties map are field names, never zod's bookkeeping.
    if (key === 'properties' && isRecord(value)) {
      return [[key, buildFieldMap(value)]];
    }

    const clean = buildCleanValue(value);

    return clean === undefined ? [] : [[key, clean]];
  });

  return Object.fromEntries(entries);
}

// A time field takes text, which the surface reads as a time in the user's zone. A time that may be
// null still takes null.
function buildTimeField(node: SchemaNode): JsonObject {
  const description = node['description'];

  const hint =
    "Write it as an ISO 8601 date and time, such as 2027-01-01T09:00, read in the user's zone, or with a UTC offset, such as 2027-01-01T09:00+00:00.";

  const text = typeof description === 'string' ? `${description} ${hint}` : hint;
  const branches = Array.isArray(node['anyOf']) ? node['anyOf'] : [];
  const isNullable = branches.some((branch) => isRecord(branch) && branch['type'] === 'null');

  return isNullable
    ? { anyOf: [{ type: 'string' }, { type: 'null' }], description: text }
    : { type: 'string', description: text };
}

// A subject field takes the short ID of any record its types allow; its own description says which.
function buildSubjectField(node: SchemaNode): JsonObject {
  const description = node['description'];

  return typeof description === 'string' ? { type: 'string', description } : { type: 'string' };
}

// z.int() adds the safe-integer limits as bounds; a bound a schema sets itself stays.
function isSafeIntegerBound(key: string, value: unknown): boolean {
  return (
    (key === 'minimum' && value === Number.MIN_SAFE_INTEGER) ||
    (key === 'maximum' && value === Number.MAX_SAFE_INTEGER)
  );
}

function buildFieldMap(fields: SchemaNode): JsonObject {
  return Object.fromEntries(
    Object.entries(fields).flatMap(([name, field]): [string, JsonValue][] =>
      isRecord(field) ? [[name, buildCleanObject(field)]] : [],
    ),
  );
}

function buildCleanValue(value: unknown): JsonValue | undefined {
  if (Array.isArray(value)) {
    return value.flatMap((item: unknown) => {
      const clean = buildCleanValue(item);

      return clean === undefined ? [] : [clean];
    });
  }

  if (isRecord(value)) {
    return buildCleanObject(value);
  }

  if (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean'
  ) {
    return value;
  }

  return undefined;
}
