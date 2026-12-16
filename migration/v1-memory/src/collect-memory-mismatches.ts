import type { Mismatch } from '@heynixie/v1-import/extension';
import { buildV1ShortID } from './plan/build-v1-short-id.ts';
import type { V1ItemRow } from './types.ts';

interface ProjectedItem {
  readonly itemID: string;

  // the staged memory_items row, as the store returned it
  readonly row: unknown;
}

// Each staged item must read as v1 showed it: the same short ID, state, version, pin and subject.
export function collectMemoryMismatches(
  items: readonly V1ItemRow[],
  projected: readonly ProjectedItem[],
): readonly Mismatch[] {
  const staged = new Map(projected.map((entry) => [entry.itemID, entry.row]));

  return items.flatMap((item) => {
    const row = staged.get(item.item_id);

    if (typeof row !== 'object' || row === null) {
      return [
        { what: 'memory-item-missing', detail: `v1 memory item ${item.item_id} has no staged row` },
      ];
    }

    const isForgotten = item.state === 'forgotten' || item.state === 'forgetting';

    const expected = {
      short_id: item.short_id ?? buildV1ShortID(item.item_id),
      state: isForgotten ? 'forgotten' : item.state,
      version: item.version,
      is_pinned: isForgotten ? 0 : item.is_pinned,
      subject: isForgotten ? null : (item.subject ?? 'owner'),
    };

    return Object.entries(expected).flatMap(([column, value]) => {
      const actual: unknown = Reflect.get(row, column);

      return actual === value
        ? []
        : [
            {
              what: `memory-item-${column.replaceAll('_', '-')}`,
              detail: `v1 memory item ${item.item_id} has ${column} ${String(value)}, the staged row ${String(actual)}`,
            },
          ];
    });
  });
}
