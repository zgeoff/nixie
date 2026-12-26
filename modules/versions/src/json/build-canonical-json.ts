import type { JsonValue } from '@heynixie/kernel';

// The same JSON text for two values that hold the same data, whatever their key order.
export function buildCanonicalJSON(value: JsonValue): string {
  if (isJsonArray(value)) {
    return `[${value.map((entry) => buildCanonicalJSON(entry)).join(',')}]`;
  }

  if (typeof value === 'object' && value !== null) {
    const entries = Object.keys(value)
      .toSorted()
      .map((key) => `${JSON.stringify(key)}:${buildCanonicalJSON(value[key] ?? null)}`);

    return `{${entries.join(',')}}`;
  }

  return JSON.stringify(value);
}

function isJsonArray(value: JsonValue): value is readonly JsonValue[] {
  return Array.isArray(value);
}
