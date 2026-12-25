import type { MemoryItem } from '../types.ts';

// An item as memory.recall answers it: active, unpinned, and written by you.
export function buildMockMemoryItem(overrides: Partial<MemoryItem> = {}): MemoryItem {
  return {
    itemID: 'item-1',
    shortID: 'm-7',
    version: 2,
    wordsVersion: 2,
    state: 'active',
    subject: 'owner',
    provenance: 'owner',
    labelsProvenance: 'owner',
    text: 'Waters the ferns on Mondays',
    gist: 'fern watering',
    topic: 'home/garden',
    triggers: [],
    isPinned: false,
    untilMs: null,
    createdAtMs: 1,
    editedAtMs: 2,
    writtenBy: 'owner',
    threadID: null,
    model: null,
    usage: 'never came up',
    sources: [],
    ...overrides,
  };
}
