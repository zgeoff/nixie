import type { JSONObject, JSONValue } from '@heynixie/log/records';
import { redactSecretText } from './redact-secret-text';

// Dots out each secret from every string of an object, to any depth
export function redactSecretsInObject(value: JSONObject, secrets: readonly string[]): JSONObject {
  return Object.fromEntries(
    Object.entries(value).map(([name, entry]) => [name, redactEntry(entry, secrets)]),
  );
}

function redactEntry(value: JSONValue, secrets: readonly string[]): JSONValue {
  if (typeof value === 'string') {
    return redactSecretText(value, secrets);
  }

  if (isList(value)) {
    return value.map((item) => redactEntry(item, secrets));
  }

  if (value !== null && typeof value === 'object') {
    return redactSecretsInObject(value, secrets);
  }

  return value;
}

function isList(value: JSONValue): value is readonly JSONValue[] {
  return Array.isArray(value);
}
