import type { MemoryRefusal } from '../types.ts';
import type { ItemLookup } from './read-memory-items.ts';

// A change names the version it read, so a change made from a stale read never lands.
export function pickItemRefusal(
  itemID: string,
  lookup: ItemLookup,
  version: number,
  ownerName: string,
): MemoryRefusal | null {
  if (lookup.kind === 'missing') {
    return { code: 'NOT_FOUND', message: `no item ${itemID}; recall to find the item's ID` };
  }

  if (lookup.kind === 'damaged') {
    return {
      code: 'DAMAGED',
      message: `item ${itemID} can't be read (${lookup.detail}); ${ownerName} can forget it`,
    };
  }

  if (lookup.item.version !== version) {
    return {
      code: 'STALE_VERSION',
      message: `item ${lookup.item.shortID} is at version ${lookup.item.version}, not ${version}; recall it and try again`,
    };
  }

  return null;
}
