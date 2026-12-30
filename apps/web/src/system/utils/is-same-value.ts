import { sortValues } from './sort-values.ts';

// Whether two JSON values say the same. The order of an object's keys and a key with no value count for
// nothing.
export function isSameValue(first: unknown, second: unknown): boolean {
  return toSortedText(first) === toSortedText(second);
}

function toSortedText(value: unknown): string {
  return (
    JSON.stringify(value, (_key, held: unknown) =>
      typeof held === 'object' && held !== null && !Array.isArray(held)
        ? Object.fromEntries(
            sortValues(Object.entries(held), ([left], [right]) => (left < right ? -1 : 1)),
          )
        : held,
    ) ?? ''
  );
}
