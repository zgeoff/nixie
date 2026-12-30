import type { HeldItem } from './types.ts';

export interface MarkedItem {
  readonly itemID: string;
  readonly version: number;
}

export type MarkStep =
  | { readonly kind: 'missing'; readonly itemIDs: readonly string[] }
  | { readonly kind: 'stale'; readonly itemIDs: readonly string[] }
  | { readonly kind: 'not-own'; readonly itemIDs: readonly string[] }
  | { readonly kind: 'apply'; readonly items: readonly MarkedItem[] };

export interface MarkFacts {
  // the items within the caller's reach
  readonly held: ReadonlyMap<string, HeldItem>;

  // the current version of each item that isn't forgotten
  readonly versions: ReadonlyMap<string, number>;
  readonly isSystem: boolean;
}

// Which items a mark changes. It changes all of them or none, and leaves out each item that is as
// asked already. Only the agent that made an item, or the user, makes it agent level again.
export function pickMarkStep(wanted: readonly MarkedItem[], facts: MarkFacts): MarkStep {
  const items = [...new Map(wanted.map((item) => [item.itemID, item])).values()];

  const missing = items.filter(
    (item) => !facts.held.has(item.itemID) || !facts.versions.has(item.itemID),
  );

  if (missing.length > 0) {
    return { kind: 'missing', itemIDs: missing.map((item) => item.itemID) };
  }

  const changed = items.filter((item) => facts.held.get(item.itemID)?.isSystem !== facts.isSystem);

  // an item that is as asked already is done, so its version no longer matters
  const stale = changed.filter((item) => facts.versions.get(item.itemID) !== item.version);

  if (stale.length > 0) {
    return { kind: 'stale', itemIDs: stale.map((item) => item.itemID) };
  }

  const others = facts.isSystem
    ? []
    : changed.filter((item) => facts.held.get(item.itemID)?.isOwn !== true);

  return others.length > 0
    ? { kind: 'not-own', itemIDs: others.map((item) => item.itemID) }
    : { kind: 'apply', items: changed };
}
