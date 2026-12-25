import { toSentenceStart } from '@heynixie/agent';
import type { MemoryRefusal } from '../types.ts';
import type { ItemLookup } from './read-memory-items.ts';

// A change names the version it read, so a change made from a stale read never lands.
export function pickItemRefusal(
  lookup: ItemLookup,
  version: number,
  ownerName: string,
): MemoryRefusal | null {
  if (lookup.kind === 'missing') {
    return {
      code: 'NOT_FOUND',
      message: 'No memory item has that ID. Find it with memory_recall.',
    };
  }

  if (lookup.kind === 'damaged') {
    return {
      code: 'DAMAGED',
      message: `That item is damaged, so nixie can't read it. ${toSentenceStart(ownerName)} can still forget it.`,
    };
  }

  if (lookup.item.version !== version) {
    return {
      code: 'STALE_VERSION',
      message: `Item ${lookup.item.shortID} is at version ${lookup.item.version} now, not ${version}, so nothing changed. Read it again with memory_recall.`,
    };
  }

  return null;
}
