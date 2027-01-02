import { toExactOptional } from '@zgeoff/std';
import type { CoveredItem, WaitingItem } from '../types.ts';
import { buildItemKey } from './build-item-key.ts';

// The items as a notice covers them, each new unless the last one covered it since the same time.
export function markItems(
  items: readonly WaitingItem[],
  covered: readonly CoveredItem[],
): readonly CoveredItem[] {
  const known = new Set(covered.map((item) => buildItemKey(item)));

  return items.map((item) => {
    const named = {
      type: item.subject.type,
      id: item.subject.id,
      sinceMs: item.sinceMs,
      ...toExactOptional({ rewordedAtMs: item.rewordedAtMs }),
    };

    return { ...named, isNew: !known.has(buildItemKey(named)) };
  });
}
