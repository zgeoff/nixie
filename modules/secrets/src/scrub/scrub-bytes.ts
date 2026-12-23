import { scrubUntil } from './scrub-until.ts';
import type { ValueForm } from './types.ts';

// Replaces each occurrence of any form with its mark. Where 2 forms start at the same place, the
// longer match is scrubbed whole.
export function scrubBytes(bytes: Uint8Array, forms: readonly ValueForm[]): Uint8Array {
  const source = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const run = scrubUntil(source, forms, (text) => text.length);

  return run.parts.length === 1 && run.parts[0] === source ? bytes : Buffer.concat(run.parts);
}
