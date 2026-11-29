import type { ContractOutputs } from '@heynixie/contract';

export type ListedPlace = ContractOutputs['places']['list']['places'][number];

const widest: readonly ListedPlace['trust'][] = ['self', 'act', 'read', 'known', 'blocked'];

// The widest level first, so the places nixie trusts most come before the rest, then by key.
export function sortPlaces(places: readonly ListedPlace[]): readonly ListedPlace[] {
  return places.toSorted(
    (left, right) =>
      widest.indexOf(left.trust) - widest.indexOf(right.trust) || left.key.localeCompare(right.key),
  );
}
