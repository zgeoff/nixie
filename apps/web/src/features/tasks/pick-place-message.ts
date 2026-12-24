import { toPlaceHash } from './to-place-hash.ts';
import type { ThreadEntry } from './types.ts';

// The message that a link to a time opens at: the last one that had come by then. null when the hash
// names no time, or the messages shown all came later.
export function pickPlaceMessage(
  entries: readonly Pick<ThreadEntry, 'messageID' | 'atMs'>[],
  hash: string,
): string | null {
  const atMs = Number(hash.replace(/^at-/u, ''));

  return hash === '' || hash !== toPlaceHash(atMs)
    ? null
    : (entries.findLast((entry) => entry.atMs <= atMs)?.messageID ?? null);
}
