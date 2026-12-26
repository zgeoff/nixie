import { toPlaceHash } from './to-place-hash.ts';

// The time that a link to a place on a task's page names, or null when the hash names none.
export function parsePlaceHash(hash: string): number | null {
  const atMs = Number(hash.replace(/^at-/u, ''));

  return hash !== '' && hash === toPlaceHash(atMs) ? atMs : null;
}
