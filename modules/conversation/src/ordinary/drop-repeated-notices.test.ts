import { expect, test } from 'bun:test';
import { dropRepeatedNotices } from './drop-repeated-notices.ts';
import type { OrdinaryMessage } from './types.ts';

function setupTest() {
  const message: OrdinaryMessage = {
    threadID: 'orchard',
    messageID: 'plain',
    author: { kind: 'user' },
    originThreadID: null,
    scheduleID: null,
    replyTo: null,
    recipientMembershipIDs: [],
    atMs: 1000,
    seq: 1,
    words: { text: 'The orchard is quiet.' },
    turnID: null,
    sourceMessageID: null,
  };

  const author = { kind: 'feature', feature: 'conversation' } as const;

  return {
    message,
    copies: [
      { ...message, messageID: 'first-copy', author, seq: 2 },
      { ...message, messageID: 'second-copy', author, seq: 3 },
    ],
    later: { ...message, messageID: 'later', author, seq: 4, atMs: 2000 },
  };
}

test.each([
  { way: 'the last copy on the way forwards', isNewest: false, kept: 'second-copy' },
  { way: 'the first copy on the way back', isNewest: true, kept: 'first-copy' },
])('it keeps $way, and every other message', (row) => {
  const ctx = setupTest();
  const shown = dropRepeatedNotices([ctx.message, ...ctx.copies, ctx.later], row.isNewest);

  expect(shown.map((message) => message.messageID)).toStrictEqual(['plain', row.kept, 'later']);
});

test('it keeps two messages that you wrote with the same words at the same time', () => {
  const ctx = setupTest();
  const messages = [ctx.message, { ...ctx.message, messageID: 'again', seq: 2 }];
  const shown = dropRepeatedNotices(messages, true);

  expect(shown).toStrictEqual(messages);
});
