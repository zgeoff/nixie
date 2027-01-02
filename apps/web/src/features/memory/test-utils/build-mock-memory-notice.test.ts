import { expect, test } from 'bun:test';
import { buildMockMemoryNotice } from './build-mock-memory-notice.ts';

test('it builds an open notice of a remembered item, with the overrides applied', () => {
  expect(buildMockMemoryNotice({ change: 'edited', version: 2 })).toStrictEqual({
    agentID: 'agent-1',
    isSystem: false,
    noticeID: 'notice-1',
    actionID: null,
    seq: 1,
    atMs: 1_800_000_000_000,
    actorID: 'actor-assistant',
    threadID: 'conversation',
    itemID: 'item-1',
    shortID: 'm1',
    change: 'edited',
    version: 2,
    untilMs: null,
    text: 'The spare key is under the blue pot',
    sources: [],
    state: 'active',
    undo: 'available',
  });
});
