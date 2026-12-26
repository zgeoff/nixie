import type { JsonValue } from '@heynixie/kernel';

// The value as JSON with the keys of each object in order, so two matches that ask for the same read
// the same.
export function formatSortedJSON(value: JsonValue): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }

  if (Array.isArray(value)) {
    return `[${value.map((item: JsonValue) => formatSortedJSON(item)).join(',')}]`;
  }

  const entries = Object.entries(value)
    .toSorted(([left], [right]) => compareKeys(left, right))
    .map(([key, item]) => `${JSON.stringify(key)}:${formatSortedJSON(item)}`);

  return `{${entries.join(',')}}`;
}

function compareKeys(left: string, right: string): number {
  if (left === right) {
    return 0;
  }

  return left < right ? -1 : 1;
}
