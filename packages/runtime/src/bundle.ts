import type { Feature } from '@heynixie/core';
import type { Bundle, LeafOf, Part, Resource, Worker } from './types.ts';

interface BundleOptions<Ps extends readonly Part[]> {
  features: Ps;
  resources?: readonly Resource[];
  workers?: readonly Worker[];
}

// Flattens the parts as it is built, so a parent never passes on a child's exports and the client
// type needs no recursion through the tree. Throws when different features share a name.
export function bundle<const Ps extends readonly Part[], const X extends object>(
  definition: BundleOptions<Ps> & { exports: X },
): Bundle<X, LeafOf<Ps[number]>>;

export function bundle<const Ps extends readonly Part[]>(
  definition: BundleOptions<Ps>,
): Bundle<Record<never, never>, LeafOf<Ps[number]>>;

export function bundle(definition: BundleOptions<readonly Part[]> & { exports?: object }): Bundle {
  const bundles = definition.features.filter((part) => isBundle(part));
  const resources = [definition.resources ?? [], ...bundles.map((child) => child.resources)];
  const workers = [definition.workers ?? [], ...bundles.map((child) => child.workers)];

  return Object.freeze({
    features: Object.freeze(collectLeaves(definition.features)),
    resources: Object.freeze(collectUnique(resources)),
    workers: Object.freeze(collectUnique(workers)),
    exports: definition.exports ?? {},
  });
}

function isBundle(part: Part): part is Bundle {
  return !isFeature(part);
}

function isFeature(part: Part): part is Feature {
  return 'ops' in part;
}

// leaves sorted by name, each instance once; the same name on two instances fails in any order
function collectLeaves(parts: readonly Part[]): Feature[] {
  const unique = new Set(parts.flatMap((part) => (isFeature(part) ? [part] : part.features)));

  const byName = Map.groupBy(unique, (leaf) => leaf.name);
  const clashes = [...byName].filter(([, group]) => group.length > 1).map(([name]) => name);

  if (clashes.length > 0) {
    throw new Error(`different features share the name ${clashes.toSorted().join(', ')}`);
  }

  return [...unique].toSorted((left, right) => (left.name < right.name ? -1 : 1));
}

function collectUnique<T>(lists: readonly (readonly T[])[]): T[] {
  return [...new Set(lists.flat())];
}
