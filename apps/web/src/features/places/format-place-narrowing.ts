import type { PlaceNarrowing } from './types.ts';

export function formatPlaceNarrowing(
  narrowing: Pick<PlaceNarrowing, 'place' | 'isRemoved'>,
): string {
  return narrowing.isRemoved ? `Removed ${narrowing.place}` : `Blocked ${narrowing.place}`;
}
