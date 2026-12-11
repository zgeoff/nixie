import { readDeliverableItems } from '../item/read-deliverable-items';
import type { MemorySource, StoreParts } from '../types';
import { MemoryItemNotFoundError } from '../utils/error/memory-item-not-found-error';

// The sources of each item as it stands, a retired item's too, each event once. A source whose
// event was forgotten stays, so an edit that merges the item carries it over.
export async function readItemSources(
  parts: StoreParts,
  itemIDs: readonly string[],
): Promise<readonly MemorySource[]> {
  const unique = [...new Set(itemIDs)];

  const items = await parts.lock(() =>
    readDeliverableItems(parts, {
      itemIDs: unique,
      states: ['active', 'retired'],
      includeHistory: false,
    }),
  );

  const missing = unique.find((itemID) => !items.some((item) => item.itemID === itemID));

  if (missing !== undefined) {
    throw new MemoryItemNotFoundError(missing);
  }

  const seen = new Set<number>();

  return items.flatMap((item) =>
    item.sources.flatMap((source) => {
      if (seen.has(source.eventID)) {
        return [];
      }

      seen.add(source.eventID);

      return [{ eventID: source.eventID, kind: source.kind, tool: source.tool, task: source.task }];
    }),
  );
}
