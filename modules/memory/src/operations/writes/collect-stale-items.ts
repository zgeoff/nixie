import type { ShownItem } from '../../inputs/forget-input.ts';

export interface HeldItem {
  readonly version: number;
  readonly state: 'active' | 'retired';
}

// The items that are gone, or that changed since the page showed them.
export function collectStaleItems(
  shown: readonly ShownItem[],
  held: ReadonlyMap<string, HeldItem>,
): readonly string[] {
  return shown.flatMap((item) => {
    const current = held.get(item.itemID);

    return current?.version === item.version && current.state === item.state ? [] : [item.itemID];
  });
}
