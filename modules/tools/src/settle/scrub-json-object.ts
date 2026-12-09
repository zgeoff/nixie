import type { JSONObject, JSONValue } from '@heynixie/log/records';

// Runs the scrub over every key and string of an object, to any depth. A number whose digits the
// scrub changes, such as a card number a tool returns as a JSON number, becomes the scrubbed text.
export function scrubJSONObject(object: JSONObject, scrub: (text: string) => string): JSONObject {
  return Object.fromEntries(
    Object.entries(object).map(([key, value]) => [scrub(key), scrubValue(value, scrub)]),
  );
}

function scrubValue(value: JSONValue, scrub: (text: string) => string): JSONValue {
  if (typeof value === 'string') {
    return scrub(value);
  }

  if (typeof value === 'number') {
    const text = String(value);
    const scrubbed = scrub(text);

    return scrubbed === text ? value : scrubbed;
  }

  if (isJSONArray(value)) {
    return value.map((item) => scrubValue(item, scrub));
  }

  return value !== null && typeof value === 'object' ? scrubJSONObject(value, scrub) : value;
}

function isJSONArray(value: JSONValue): value is readonly JSONValue[] {
  return Array.isArray(value);
}
