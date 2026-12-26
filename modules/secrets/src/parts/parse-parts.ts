import { isRecord } from '@zgeoff/std';
import type { SecretParts } from '../types.ts';

// Each part of a value by its name, or null for a value that isn't JSON of exactly the listed parts,
// each a text with something in it.
export function parseParts(value: string, parts: SecretParts): ReadonlyMap<string, string> | null {
  const held = parseJSON(value);

  if (!isRecord(held)) {
    return null;
  }

  const found = Object.entries(held).flatMap(([name, text]) =>
    Object.hasOwn(parts, name) && typeof text === 'string' && text !== ''
      ? [[name, text] as const]
      : [],
  );

  const isWhole =
    found.length === Object.keys(held).length && found.length === Object.keys(parts).length;

  return isWhole ? new Map(found) : null;
}

function parseJSON(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}
