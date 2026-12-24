import type { JsonObject, JsonValue } from '@heynixie/kernel';
import { isRecord } from '@zgeoff/std';
import { pickShownNames } from '../names/pick-shown-names.ts';
import type { SchemaNode } from '../types.ts';

// The input schema the model reads: the operation's schema without zod's bookkeeping, with each
// time field taking text in the user's zone, under a name with no unit, and each subject field taking
// a short ID.
export function buildModelSchema(schema: SchemaNode): JsonObject {
  return buildCleanObject(schema, schema);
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

function buildCleanObject(node: SchemaNode, root: SchemaNode): JsonObject {
  if (node['field'] === 'time') {
    return buildTimeField(node);
  }

  if (node['field'] === 'subject') {
    return buildSubjectField(node);
  }

  const shownNames = pickShownNames(node['properties'], root);

  const entries = Object.entries(node).flatMap(([key, value]): [string, JsonValue][] => {
    if (BOOKKEEPING_KEYS.has(key) || isSafeIntegerBound(key, value)) {
      return [];
    }

    // The keys of a properties map are field names, never zod's bookkeeping.
    if (key === 'properties' && isRecord(value)) {
      return [[key, buildFieldMap(value, shownNames, root)]];
    }

    if (key === 'required' && Array.isArray(value)) {
      return [[key, value.map((name) => shownNames.get(String(name)) ?? String(name))]];
    }

    const clean = buildCleanValue(value, root);

    return clean === undefined ? [] : [[key, clean]];
  });

  return Object.fromEntries(entries);
}

// A time field takes text, which the surface reads as a time in the user's zone. A time that may be
// null still takes null.
function buildTimeField(node: SchemaNode): JsonObject {
  const description = node['description'];

  const hint =
    'Write an ISO 8601 date and time, such as 2027-01-01T09:00, which is local time unless it ends in a UTC offset, such as +10:00.';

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

function buildFieldMap(
  fields: SchemaNode,
  shownNames: ReadonlyMap<string, string>,
  root: SchemaNode,
): JsonObject {
  return Object.fromEntries(
    Object.entries(fields).flatMap(([name, field]): [string, JsonValue][] =>
      isRecord(field) ? [[shownNames.get(name) ?? name, buildCleanObject(field, root)]] : [],
    ),
  );
}

function buildCleanValue(value: unknown, root: SchemaNode): JsonValue | undefined {
  if (Array.isArray(value)) {
    return value.flatMap((item: unknown) => {
      const clean = buildCleanValue(item, root);

      return clean === undefined ? [] : [clean];
    });
  }

  if (isRecord(value)) {
    return buildCleanObject(value, root);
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
