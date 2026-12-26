import type { JsonValue } from '../core-tier/types.ts';
import { toCanonicalJSON } from './to-canonical-json.ts';

// The same value digests the same whatever its key order. The key ring keys the digest, so nobody can
// match a stored one against guesses from the store alone.
export function buildJSONDigest(
  label: string,
  value: JsonValue,
  fingerprint: (purpose: string, value: Uint8Array) => Uint8Array,
): string {
  const bytes = new TextEncoder().encode(toCanonicalJSON([label, value]));

  return [...fingerprint('kernel.input', bytes)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}
