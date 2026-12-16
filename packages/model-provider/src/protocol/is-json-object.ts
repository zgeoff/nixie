import { isRecord } from '@zgeoff/std';
import type { JsonObject, JsonValue } from '../types.ts';

export function isJsonObject(value: unknown): value is JsonObject {
  return (
    isRecord(value) &&
    !Array.isArray(value) &&
    Object.values(value).every((item) => isJsonValue(item))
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
    return value.every((item: unknown) => isJsonValue(item));
  }

  return isJsonObject(value);
}
