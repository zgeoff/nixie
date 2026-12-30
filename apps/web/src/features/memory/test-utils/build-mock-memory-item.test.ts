import { expect, test } from 'bun:test';
import { buildMockMemoryItem } from './build-mock-memory-item.ts';

test('it builds an active item, with the overrides applied', () => {
  expect(buildMockMemoryItem({ version: 3 })).toStrictEqual({
    itemID: 'item-1',
    shortID: 'm-7',
    agentID: 'agent-1',
    isSystem: false,
    version: 3,
    wordsVersion: 2,
    state: 'active',
    subject: 'owner',
    provenance: 'owner',
    text: 'Waters the ferns on Mondays',
    gist: 'fern watering',
    topic: 'home/garden',
    triggers: [],
    untilMs: null,
    createdAtMs: 1,
    editedAtMs: 2,
    writtenBy: 'owner',
    threadID: null,
    model: null,
    isApproved: false,
    usage: 'never came up',
    sources: [],
  });
});
