import type { AttachHook, Bundle, Closable, Feature, LeafOf, Part } from '../types.ts';

interface BundleDefinition<Ps extends readonly Part[]> {
  features: Ps;

  // closed by start in reverse order: a parent's own resources close after its children's
  resources?: readonly Closable[];

  // runs once start has taken every resource and assembled the app, before start hands it out
  attach?: AttachHook;
}

// A frozen record of the flattened features, resources and attach hooks, and the author's typed
// handles. Exports never change which operations assembly registers.
export function bundle<const Ps extends readonly Part[], const X extends object>(
  definition: BundleDefinition<Ps> & { exports: X },
): Bundle<X, LeafOf<Ps[number]>>;

export function bundle<const Ps extends readonly Part[]>(
  definition: BundleDefinition<Ps> & { exports?: never },
): Bundle<Record<never, never>, LeafOf<Ps[number]>>;

export function bundle(
  definition: BundleDefinition<readonly Part[]> & { exports?: object },
): Bundle {
  const children = definition.features.filter((part) => isBundle(part));
  const childResources = children.map((child) => child.resources);
  const childHooks = children.map((child) => child.attach);
  const hook = definition.attach;

  // a new function per bundle, so two bundles that pass the same hook each run it
  const own: AttachHook[] = hook === undefined ? [] : [(app, life) => hook(app, life)];

  return Object.freeze({
    features: Object.freeze(collectFeatures(definition.features)),
    exports: definition.exports ?? {},
    resources: Object.freeze(collectLastUnique([definition.resources ?? [], ...childResources])),
    attach: Object.freeze(collectUnique([...childHooks, own])),
  });
}

// The parts' features in declared order, each instance once. Assembly refuses two instances that
// share a name.
export function collectFeatures(parts: readonly Part[]): Feature[] {
  return collectUnique(parts.map((part) => (isBundle(part) ? part.features : [part])));
}

function isBundle(part: Part): part is Bundle {
  return !('ops' in part);
}

// Keeps each item at its last place, so a resource shared by two bundles sits after both and closes
// before either.
function collectLastUnique<T>(lists: readonly (readonly T[])[]): T[] {
  return [...new Set(lists.flat().toReversed())].toReversed();
}

function collectUnique<T>(lists: readonly (readonly T[])[]): T[] {
  return [...new Set(lists.flat())];
}
