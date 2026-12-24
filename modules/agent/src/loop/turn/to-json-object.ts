import type { JsonObject, JsonValue } from '@heynixie/kernel';

// Copies a plain value into JSON, dropping undefined keys, so a typed object can go into an
// event's payload. Throws on a value JSON can't hold, which only a bug gives.
export function toJsonObject(value: object): JsonObject {
  const copy = toJsonValue(value);

  if (!isJsonObject(copy)) {
    throw new TypeError('the value is not a JSON object');
  }

  return copy;
}

function toJsonValue(value: unknown): JsonValue {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') {
    return value;
  }

  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((item: unknown) => toJsonValue(item));
  }

  if (typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).flatMap(([key, item]: [string, unknown]) =>
        item === undefined ? [] : [[key, toJsonValue(item)]],
      ),
    );
  }

  throw new TypeError(`JSON can't hold a ${typeof value}`);
}

export function isJsonObject(value: JsonValue | undefined): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
