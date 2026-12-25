import type { LabelRow } from '../items/read-label-rows.ts';
import type { UsageTable } from '../types.ts';

export interface UnusedItem {
  readonly row: LabelRow;
  readonly usage: UsageTable | null;
}

// The items that never came up first, then those that last came up longest ago, the older item first
// on a tie. An item recalled by its ID alone never came up, and one saved since had no chance to.
export function collectUnused(
  rows: readonly LabelRow[],
  usage: ReadonlyMap<string, UsageTable>,
  beforeMs: number,
): readonly UnusedItem[] {
  return rows
    .map((row) => ({ row, usage: usage.get(row.itemID) ?? null }))
    .filter((item) => item.row.createdAtMs < beforeMs && getLastAtMs(item) < beforeMs)
    .toSorted(
      (left, right) =>
        getLastAtMs(left) - getLastAtMs(right) || left.row.createdSeq - right.row.createdSeq,
    );
}

function getLastAtMs(item: UnusedItem): number {
  return item.usage?.last_at_ms ?? 0;
}
