import { toPlaceHash } from './to-place-hash.ts';
import type { ThreadEntry } from './types.ts';

// The message that a link to a time opens at: the last one that had come by then, or the newest when
// those shown all came later. null when the hash names no time.
export function pickPlaceMessage(
  entries: readonly Pick<ThreadEntry, 'messageID' | 'atMs'>[],
  hash: string,
): string | null {
  const atMs = Number(hash.replace(/^at-/u, ''));

  return hash === '' || hash !== toPlaceHash(atMs)
    ? null
    : ((entries.findLast((entry) => entry.atMs <= atMs) ?? entries.at(-1))?.messageID ?? null);
}
