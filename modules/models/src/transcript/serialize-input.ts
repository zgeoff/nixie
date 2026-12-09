import type { JSONValue } from '@heynixie/log/records';

// Writes JSON text with each object's keys sorted, so equal inputs give equal bytes. It writes each
// object itself, because an object lists a key that reads as a whole number before every other key,
// whatever order the keys were added in.
export function serializeInput(value: JSONValue): string {
  if (Array.isArray(value)) {
    // Array.from visits a hole as undefined, where map skips it and leaves a bare comma.
    const items = Array.from(value, (item: JSONValue | undefined) =>
      item === undefined ? 'null' : serializeInput(item),
    );

    return `[${items.join(',')}]`;
  }

  if (typeof value !== 'object' || value === null) {
    return JSON.stringify(value);
  }

  // A wider value at runtime can hold an undefined property, which JSON leaves out.
  const fields = Object.entries(value)
    .filter(([, field]: [string, JSONValue | undefined]) => field !== undefined)
    .toSorted(([left], [right]) => compareKeys(left, right))
    .map(([key, field]) => `${JSON.stringify(key)}:${serializeInput(field)}`);

  return `{${fields.join(',')}}`;
}

// Code-unit order, which no locale or runtime setting changes.
function compareKeys(left: string, right: string): number {
  if (left === right) {
    return 0;
  }

  return left < right ? -1 : 1;
}
