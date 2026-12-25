import type { ListedPlace } from './types.ts';

const RANKS = { yours: 0, known: 1, blocked: 2 } as const satisfies Record<
  ListedPlace['level'],
  number
>;

// Your own places first, then the known ones, then the blocked ones, each in the order nixie gave.
export function sortPlaces(places: readonly ListedPlace[]): readonly ListedPlace[] {
  return places.toSorted((left, right) => RANKS[left.level] - RANKS[right.level]);
}
