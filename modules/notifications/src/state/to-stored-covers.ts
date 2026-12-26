import type { JsonObject } from '@heynixie/kernel';
import type { CoveredItem } from '../types.ts';

export function toStoredCovers(items: readonly CoveredItem[]): readonly JsonObject[] {
  return items.map((item) => ({
    type: item.type,
    id: item.id,
    sinceMs: item.sinceMs,
    isNew: item.isNew,
  }));
}
