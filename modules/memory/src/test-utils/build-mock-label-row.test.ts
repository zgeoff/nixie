import { expect, test } from 'bun:test';
import { buildMockLabelRow } from './build-mock-label-row.ts';

test('it builds an active item, with the overrides applied', () => {
  expect(buildMockLabelRow({ topic: 'Places/Library' })).toStrictEqual({
    itemID: 'item-1',
    shortID: 'mem_aaaa',
    version: 1,
    wordsVersion: 1,
    subject: 'owner',
    state: 'active',
    gist: 'a note',
    topic: 'Places/Library',
    createdAtMs: 1,
    createdSeq: 1,
    agentID: 'agent-1',
    isSystem: false,
    isOwn: true,
    aboutName: null,
  });
});
