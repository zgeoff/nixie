import type { ContractOutputs } from '@heynixie/contract';

export type ListedPlace = ContractOutputs['places']['list']['places'][number];

const widest: readonly ListedPlace['trust'][] = ['self', 'known', 'none', 'blocked'];

// Your own places first, then the known ones, then by key.
export function sortPlaces(places: readonly ListedPlace[]): readonly ListedPlace[] {
  return places.toSorted(
    (left, right) =>
      widest.indexOf(left.trust) - widest.indexOf(right.trust) || left.key.localeCompare(right.key),
  );
}
