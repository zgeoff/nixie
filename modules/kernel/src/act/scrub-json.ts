import type { JsonObject, JsonValue } from '../core-tier/types.ts';
import { collectScrubbedKeys } from './collect-scrubbed-keys.ts';

// The same value with every string and number put through the scrub, the keys included, because a key
// can be a word the user chose. A number the scrub changes becomes its scrubbed text.
export function scrubJSON(value: JsonValue, scrubText: (text: string) => string): JsonValue {
  if (typeof value === 'string') {
    return scrubText(value);
  }

  if (typeof value === 'number') {
    const text = String(value);
    const scrubbed = scrubText(text);

    return scrubbed === text ? value : scrubbed;
  }

  if (isList(value)) {
    return value.map((item) => scrubJSON(item, scrubText));
  }

  if (typeof value === 'object' && value !== null) {
    return scrubJSONObject(value, scrubText);
  }

  return value;
}

export function scrubJSONObject(
  value: JsonObject,
  scrubText: (text: string) => string,
): JsonObject {
  const keys = collectScrubbedKeys(Object.keys(value), scrubText);

  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      keys.get(key) ?? scrubText(key),
      scrubJSON(item, scrubText),
    ]),
  );
}

// Array.isArray narrows no readonly array.
function isList(value: JsonValue): value is readonly JsonValue[] {
  return Array.isArray(value);
}
