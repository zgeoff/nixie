import type { JsonValue } from '@heynixie/kernel';

// The same text for two values that hold the same data, whatever the order a server wrote its keys in.
export function buildCanonicalJSON(value: JsonValue): string {
  if (isList(value)) {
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

function isList(value: JsonValue): value is readonly JsonValue[] {
  return Array.isArray(value);
}
