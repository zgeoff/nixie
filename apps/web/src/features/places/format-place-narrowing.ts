import type { PlaceNarrowing } from './types.ts';

// "Lowered shop.example to blocked" or "Removed shop.example".
export function formatPlaceNarrowing(
  narrowing: Pick<PlaceNarrowing, 'place' | 'isRemoved'>,
): string {
  return narrowing.isRemoved
    ? `Removed ${narrowing.place}`
    : `Lowered ${narrowing.place} to blocked`;
}
