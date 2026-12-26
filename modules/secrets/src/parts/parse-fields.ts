import { isRecord } from '@zgeoff/std';

// What a value that is a JSON object holds, by name. Null for any other value.
export function parseFields(
  value: string,
  purpose: 'fill' | 'scrub',
): ReadonlyMap<string, unknown> | null {
  const held = parseJSON(value, purpose);

  return isRecord(held) ? new Map(Object.entries(held)) : null;
}

function parseJSON(value: string, purpose: 'fill' | 'scrub'): unknown {
  try {
    const revive = purpose === 'scrub' ? keepDigits : undefined;

    return JSON.parse(value, revive);
  } catch {
    return null;
  }
}

interface ParseContext {
  readonly source?: string;
}

// A fill must refuse a number. The scrub needs the original digits, before JSON rounds a long one.
function keepDigits(_key: string, value: unknown, context?: ParseContext): unknown {
  return typeof value === 'number' && !Number.isSafeInteger(value)
    ? (context?.source ?? value)
    : value;
}
