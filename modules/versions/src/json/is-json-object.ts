import type { JsonObject, JsonValue } from '@heynixie/kernel';
import { isRecord } from '@zgeoff/std';

// A body is sealed as JSON, so it may hold only JSON values: no undefined, function, date or
// non-finite number, which JSON would drop or change.
export function isJsonObject(value: unknown): value is JsonObject {
  return (
    isRecord(value) &&
    !Array.isArray(value) &&
    Object.values(value).every((entry) => isJsonValue(entry))
  );
}

function isJsonValue(value: unknown): value is JsonValue {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') {
    return true;
  }

  if (typeof value === 'number') {
    return Number.isFinite(value);
  }

  if (Array.isArray(value)) {
    return value.every((entry) => isJsonValue(entry));
  }

  return isPlainObject(value) && Object.values(value).every((entry) => isJsonValue(entry));
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return isRecord(value) && Object.getPrototypeOf(value) === Object.prototype;
}
