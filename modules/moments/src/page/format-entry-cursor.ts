import type { EntryPlace } from '../types.ts';

export function formatEntryCursor(place: EntryPlace): string {
  return place.position === 0 ? String(place.seq) : `${place.seq}.${place.position}`;
}
