import { expect, test } from 'bun:test';
import { buildMockThreadMessage } from './build-mock-thread-message.ts';

test('it builds a message from you, with the fields the test gives', () => {
  expect(buildMockThreadMessage({ messageID: 'msg-7', text: 'Prune the roses' })).toStrictEqual({
    messageID: 'msg-7',
    atMs: 1_800_000_000_000,
    author: { kind: 'user' },
    text: 'Prune the roses',
    sourceMessageID: null,
    turnID: null,
    originThreadID: null,
    scheduleID: null,
    replyTo: null,
    recipientMembershipIDs: [],
  });
});
