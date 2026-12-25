import { expect, test } from 'bun:test';
import { buildMockMemoryItem } from './build-mock-memory-item.ts';

test('it builds an active item, with the overrides applied', () => {
  expect(buildMockMemoryItem({ isPinned: true })).toStrictEqual({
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
    isPinned: true,
    untilMs: null,
    createdAtMs: 1,
    editedAtMs: 2,
    writtenBy: 'owner',
    threadID: null,
    model: null,
    usage: 'never came up',
    sources: [],
  });
});
