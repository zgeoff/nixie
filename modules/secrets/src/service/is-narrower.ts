import { isDeepStrictEqual } from 'node:util';
import { listBindings } from '../binding/list-bindings.ts';
import type { Binding, Sites } from '../types.ts';

// Whether the next sites let a secret go nowhere that the ones before don't.
export function isNarrower(next: Sites, before: Sites): boolean {
  if ('approvedByAction' in next || 'approvedByAction' in before) {
    return isDeepStrictEqual(next, before);
  }

  const kept = listBindings(before);

  return listBindings(next).every((binding) =>
    kept.some((present) => isBindingNarrower(binding, present)),
  );
}

function isBindingNarrower(next: Binding, before: Binding): boolean {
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
