import type { Bundle, Leaf, LeafOf, Part } from './types.ts';

interface BundleDefinition<Ps extends readonly Part[]> {
  features: Ps;
}

// Flattens the parts as it is built, so a parent never passes on a child's exports and the client
// type needs no recursion through the tree. Throws when different features share a name.
export function bundle<const Ps extends readonly Part[], const X extends object>(
  definition: BundleDefinition<Ps> & { exports: X },
): Bundle<X, LeafOf<Ps[number]>>;

export function bundle<const Ps extends readonly Part[]>(
  definition: BundleDefinition<Ps>,
): Bundle<Record<string, never>, LeafOf<Ps[number]>>;

export function bundle(
  definition: BundleDefinition<readonly Part[]> & { exports?: object },
): Bundle {
  const features = Object.freeze(collectLeaves(definition.features));

  return Object.freeze({ features, exports: definition.exports ?? {} });
}

// leaves sorted by name, each instance once; the same name on two instances fails in any order
function collectLeaves(parts: readonly Part[]): Leaf[] {
  const unique = new Set(parts.flatMap((part) => ('ops' in part ? [part] : part.features)));

  const byName = Map.groupBy(unique, (leaf) => leaf.name);
  const clashes = [...byName].filter(([, group]) => group.length > 1).map(([name]) => name);

  if (clashes.length > 0) {
    throw new Error(`different features share the name ${clashes.toSorted().join(', ')}`);
  }

  return [...unique].toSorted((left, right) => (left.name < right.name ? -1 : 1));
}
