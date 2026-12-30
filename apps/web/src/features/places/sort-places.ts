import { sortValues } from '../../system/utils/sort-values.ts';
import type { ListedPlace } from './types.ts';

const RANKS = { yours: 0, known: 1, blocked: 2 } as const satisfies Record<
  ListedPlace['level'],
  number
>;

// Your own places first, then the known ones, then the blocked ones, each part by the place. One that
// nixie can't read comes last in its part.
export function sortPlaces(places: readonly ListedPlace[]): readonly ListedPlace[] {
  return sortValues(
    places,
    (left, right) =>
      RANKS[left.level] - RANKS[right.level] ||
      Number(left.place === null) - Number(right.place === null) ||
      (left.place ?? '').localeCompare(right.place ?? ''),
  );
}
