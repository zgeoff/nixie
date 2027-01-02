import type { ItemNotice } from '../types.ts';

// A memory notice as memory.notices answers it: an item the assistant remembered, still open to undo.
export function buildMockMemoryNotice(overrides: Partial<ItemNotice> = {}): ItemNotice {
  return {
    noticeID: 'notice-1',
    actionID: null,
    seq: 1,
    atMs: 1_800_000_000_000,
    actorID: 'actor-assistant',
    threadID: 'conversation',
    itemID: 'item-1',
    shortID: 'm1',
    change: 'remembered',
    version: 1,
    untilMs: null,
    text: 'The spare key is under the blue pot',
    sources: [],
    state: 'active',
    undo: 'available',
    agentID: 'agent-1',
    isSystem: false,
    ...overrides,
  };
}
