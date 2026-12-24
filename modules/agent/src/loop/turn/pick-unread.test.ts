import { expect, test } from 'bun:test';
import { pickUnread } from './pick-unread.ts';
import type { UnreadMessage } from './types.ts';

function setupTest() {
  return {
    build: (
      messageID: string,
      wakesAtMs: number | null,
      text: string | null = 'Hi.',
    ): UnreadMessage => ({
      messageID,
      atMs: 0,
      from: 'owner',
      text,
      source: { type: 'threads.message', id: messageID },
      wakesAtMs,
      seq: 1,
      isFromUser: true,
      endsBatch: false,
    }),
    facts: {
      nowMs: 100,
      hasPendingWake: false,
      leftBeforeSeq: 0,
    },
  };
}

test('it opens a turn with every unread message once one of them is due to wake the thread', () => {
  const ctx = setupTest();
  const unread = [ctx.build('new-1', null), ctx.build('new-2', 100), ctx.build('new-3', 500)];

  expect(pickUnread(unread, ctx.facts)).toStrictEqual({
    kind: 'open',
    batch: { messages: unread, isEnded: false },
    owesTurn: false,
  });
});

test('it leaves messages that wake nobody yet, and reads them on a turn that a wake opens', () => {
  const ctx = setupTest();
  const unread = [ctx.build('new-1', null), ctx.build('new-2', 101)];

  expect([
    pickUnread(unread, ctx.facts),
    pickUnread(unread, { ...ctx.facts, hasPendingWake: true }),
  ]).toStrictEqual([
    { kind: 'leave' },
    { kind: 'open', batch: { messages: unread, isEnded: false }, owesTurn: false },
  ]);
});

test('it takes a message with no words left, which opens no turn', () => {
  const ctx = setupTest();
  const empty = ctx.build('new-1', 0, null);

  expect(pickUnread([empty, ctx.build('new-2', null)], ctx.facts)).toStrictEqual({
    kind: 'take',
    messages: [empty],
  });
});
