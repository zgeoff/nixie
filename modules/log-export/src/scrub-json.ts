import type { JsonValue } from '@heynixie/events';

// The same value with every string put through the scrub, the keys included, because a key can be a
// word the user chose.
export function scrubJSON(value: JsonValue, scrubText: (text: string) => string): JsonValue {
  if (typeof value === 'string') {
    return scrubText(value);
  }

  if (isList(value)) {
    return value.map((item) => scrubJSON(item, scrubText));
  }

  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [scrubText(key), scrubJSON(item, scrubText)]),
    );
  }

  return value;
}

// Array.isArray narrows no readonly array.
function isList(value: JsonValue): value is readonly JsonValue[] {
  return Array.isArray(value);
}
