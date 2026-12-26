import type { JsonValue } from '../core-tier/types.ts';

// The same text for the same value, whatever order its keys came in.
export function toCanonicalJSON(value: JsonValue): string {
  return JSON.stringify(sortKeys(value));
}

function sortKeys(value: JsonValue): JsonValue {
  if (value === null || typeof value !== 'object') {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((item: JsonValue) => sortKeys(item));
  }

  return Object.fromEntries(
    Object.entries(value)
      .toSorted(([left], [right]) => compareKeys(left, right))
      .map(([key, item]) => [key, sortKeys(item)]),
  );
}

function compareKeys(left: string, right: string): number {
  if (left === right) {
    return 0;
  }

  return left < right ? -1 : 1;
}
