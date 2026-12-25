import type { CoveredItem } from '../types.ts';

// The same for two items only when they are one thing that waits since one time.
export function buildItemKey(item: Omit<CoveredItem, 'isNew'>): string {
  return JSON.stringify([item.type, item.id, item.sinceMs]);
}
