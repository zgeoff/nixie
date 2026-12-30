import type { LabelRow } from '../items/read-label-rows.ts';

// An active item filed under Places, as the index and a move read it.
export function buildMockLabelRow(overrides: Partial<LabelRow> = {}): LabelRow {
  return {
    itemID: 'item-1',
    shortID: 'mem_aaaa',
    version: 1,
    wordsVersion: 1,
    subject: 'owner',
    state: 'active',
    gist: 'a note',
    topic: 'Places',
    createdAtMs: 1,
    createdSeq: 1,
    agentID: 'agent-1',
    isSystem: false,
    isOwn: true,
    aboutName: null,
    ...overrides,
  };
}
