import { isRecord } from '@zgeoff/std';

// What a value that is a JSON object holds, by name. Null for any other value.
export function parseFields(value: string): ReadonlyMap<string, unknown> | null {
  const held = parseJSON(value);

  return isRecord(held) ? new Map(Object.entries(held)) : null;
}

function parseJSON(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}
