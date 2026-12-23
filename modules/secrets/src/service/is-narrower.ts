import { isDeepStrictEqual } from 'node:util';
import type { Sites } from './attach-use.ts';

// Whether the next sites let a secret go nowhere that the ones before don't.
export function isNarrower(next: Sites, before: Sites): boolean {
  return (
    isDeepStrictEqual(next.placement, before.placement) &&
    hasAll(before.origins, next.origins) &&
    hasAll(before.hostSuffixes ?? [], next.hostSuffixes ?? []) &&
    hasAll(before.methods, next.methods) &&
    (before.paths === undefined || (next.paths !== undefined && hasAll(before.paths, next.paths)))
  );
}

function hasAll(list: readonly string[], wanted: readonly string[]): boolean {
  return wanted.every((entry) => list.includes(entry));
}
