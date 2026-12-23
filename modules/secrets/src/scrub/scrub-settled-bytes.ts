import { getHoldStart } from './get-hold-start.ts';
import { scrubUntil } from './scrub-until.ts';
import type { ValueForm } from './types.ts';

interface SettledScrub {
  // What no later byte can change, scrubbed.
  readonly settled: Uint8Array;

  // The end that could begin a form, to be read again with what comes after it.
  readonly held: Uint8Array;
}

// The same scrub for the first bytes of a text whose rest hasn't arrived. Scrubbing what is held
// together with the rest gives what one scrub of the whole text gives.
export function scrubSettledBytes(bytes: Uint8Array, forms: readonly ValueForm[]): SettledScrub {
  const source = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const run = scrubUntil(source, forms, (text, from) => getHoldStart(text, forms, from));

  return { settled: Buffer.concat(run.parts), held: source.subarray(run.end) };
}
