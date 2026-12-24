import type { JsonValue } from '../core-tier/types.ts';
import { toCanonicalJSON } from './to-canonical-json.ts';

// The same input digests the same whatever its key order, so a policy rule and a keyed repeat can
// match it. The key ring keys the digest, so a stored digest can't be matched against guesses.
export function buildInputDigest(
  operation: string,
  input: JsonValue,
  fingerprint: (purpose: string, value: Uint8Array) => Uint8Array,
): string {
  const bytes = new TextEncoder().encode(toCanonicalJSON([operation, input]));

  return [...fingerprint('kernel.input', bytes)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}
