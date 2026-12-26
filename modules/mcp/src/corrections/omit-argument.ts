import type { JsonObject, JsonValue } from '@heynixie/kernel';

// The form without one top-level argument, at its top and in each of its branches, so that nobody is
// asked for a value that nixie fills in.
export function omitArgument(form: JsonObject, name: string): JsonObject {
  return Object.fromEntries(
    Object.entries(form).map(([keyword, value]) => [keyword, omitFrom(keyword, value, name)]),
  );
}

const BRANCHES: ReadonlySet<string> = new Set(['anyOf', 'oneOf', 'allOf']);

function omitFrom(keyword: string, value: JsonValue, name: string): JsonValue {
  if (keyword === 'properties' && isObject(value)) {
    return Object.fromEntries(Object.entries(value).filter(([property]) => property !== name));
  }

  if (keyword === 'required' && isList(value)) {
    return value.filter((entry) => entry !== name);
  }

  if (BRANCHES.has(keyword) && isList(value)) {
    return value.map((branch) => (isObject(branch) ? omitArgument(branch, name) : branch));
  }

  return value;
}

function isObject(value: JsonValue): value is JsonObject {
  return typeof value === 'object' && value !== null && !isList(value);
}

function isList(value: JsonValue): value is readonly JsonValue[] {
  return Array.isArray(value);
}
