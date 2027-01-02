import type { CoveredItem, WaitingItem } from '../types.ts';
import { buildItemKey } from './build-item-key.ts';
import { markItems } from './mark-items.ts';

// Whether an item that a notice covered says something else since.
export function hasReworded(
  items: readonly WaitingItem[],
  covered: readonly CoveredItem[],
): boolean {
  const told = new Map(covered.map((item) => [buildItemKey(item), item.rewordedAtMs]));

  return markItems(items, covered).some(
    (item) => !item.isNew && told.get(buildItemKey(item)) !== item.rewordedAtMs,
  );
}
