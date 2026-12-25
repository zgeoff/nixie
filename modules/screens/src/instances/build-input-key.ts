import type { InstanceWords } from '../events/constants.ts';

// Tells a page's current inputs from older ones. A new name alone gives the same key, so the page
// hears of no change.
export function buildInputKey(inputs: InstanceWords['inputs']): string {
  return new Bun.CryptoHasher('sha256').update(JSON.stringify(inputs)).digest('base64url');
}
