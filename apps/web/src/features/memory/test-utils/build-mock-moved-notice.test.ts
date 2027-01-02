import { expect, test } from 'bun:test';
import { buildMockMovedNotice } from './build-mock-moved-notice.ts';

test('it builds a notice of a move, with the overrides applied', () => {
  expect(buildMockMovedNotice({ items: 3 })).toStrictEqual({
    noticeID: 'notice-2',
    actionID: 'notice-2',
    seq: 2,
    atMs: 1_800_000_000_000,
    actorID: 'actor-assistant',
    threadID: 'conversation',
    change: 'moved',
    items: 3,
    topics: { from: 'Places', to: 'Town' },
  });
});
