import type { JSONObject, JSONValue } from '@heynixie/log/records';

// Applies the scrub to every string of an object, to any depth
export function scrubStringsInObject(
  value: JSONObject,
  scrub: (text: string) => string,
): JSONObject {
  return Object.fromEntries(
    Object.entries(value).map(([name, entry]) => [name, scrubEntry(entry, scrub)]),
  );
}

function scrubEntry(value: JSONValue, scrub: (text: string) => string): JSONValue {
  if (typeof value === 'string') {
    return scrub(value);
  }

  if (isList(value)) {
    return value.map((item) => scrubEntry(item, scrub));
  }

  if (value !== null && typeof value === 'object') {
    return scrubStringsInObject(value, scrub);
  }

  return value;
}

function isList(value: JSONValue): value is readonly JSONValue[] {
  return Array.isArray(value);
}
