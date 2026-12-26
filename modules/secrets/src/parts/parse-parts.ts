import type { SecretParts } from '../types.ts';
import { parseFields } from './parse-fields.ts';

// Each part of a value by its name, or null for a value that isn't JSON of exactly the listed parts,
// each a text with something in it.
export function parseParts(value: string, parts: SecretParts): ReadonlyMap<string, string> | null {
  const held = parseFields(value, 'fill');

  if (held === null) {
    return null;
  }

  const found = [...held].flatMap(([name, text]) =>
    Object.hasOwn(parts, name) && typeof text === 'string' && text !== ''
      ? [[name, text] as const]
      : [],
  );

  const isWhole = found.length === held.size && found.length === Object.keys(parts).length;

  return isWhole ? new Map(found) : null;
}
