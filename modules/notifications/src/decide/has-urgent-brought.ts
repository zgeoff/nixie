import type { CoveredItem, WaitingItem } from '../types.ts';
import { buildItemKey } from './build-item-key.ts';

// Whether an urgent item that a notice brought still waits, so its push may go through quiet hours.
export function hasUrgentBrought(
  items: readonly WaitingItem[],
  covers: readonly CoveredItem[],
): boolean {
  const brought = new Set(covers.filter((item) => item.isNew).map((item) => buildItemKey(item)));

  return items.some(
    (item) =>
      item.level === 'urgent' &&
      brought.has(
        buildItemKey({ type: item.subject.type, id: item.subject.id, sinceMs: item.sinceMs }),
      ),
  );
}
