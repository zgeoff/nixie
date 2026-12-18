import type { JsonValue } from '../core-tier/types.ts';

// The same input digests the same whatever its key order, so a policy rule and a keyed repeat can
// match it. The key ring keys the digest, so a stored digest can't be matched against guesses.
export function buildInputDigest(
  operation: string,
  input: JsonValue,
  fingerprint: (purpose: string, value: Uint8Array) => Uint8Array,
): string {
  const bytes = new TextEncoder().encode(JSON.stringify([operation, sortKeys(input)]));

  return [...fingerprint('kernel.input', bytes)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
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
