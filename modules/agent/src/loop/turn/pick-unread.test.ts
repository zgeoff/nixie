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
    }),
    facts: {
      nowMs: 100,
      wasUnread: (messageID: string) => messageID.startsWith('old'),
      isInterrupted: false,
      hasPendingWake: false,
    },
  };
}

test('it opens a turn with every unread message once one of them is due to wake the thread', () => {
  const ctx = setupTest();
  const unread = [ctx.build('new-1', null), ctx.build('new-2', 100), ctx.build('new-3', 500)];

  expect(pickUnread(unread, ctx.facts)).toStrictEqual({ kind: 'open', messages: unread });
});

test('it leaves messages that wake nobody yet, and reads them on a turn that a wake opens', () => {
  const ctx = setupTest();
  const unread = [ctx.build('new-1', null), ctx.build('new-2', 101)];

  expect([
    pickUnread(unread, ctx.facts),
    pickUnread(unread, { ...ctx.facts, hasPendingWake: true }),
  ]).toStrictEqual([{ kind: 'leave' }, { kind: 'open', messages: unread }]);
});

test('it takes a message with no words left, which opens no turn', () => {
  const ctx = setupTest();
  const empty = ctx.build('new-1', 0, null);

  expect(pickUnread([empty, ctx.build('new-2', null)], ctx.facts)).toStrictEqual({
    kind: 'take',
    messages: [empty],
  });
});

test('it leaves what came during an interrupted step to the next one, unless a message waited before it', () => {
  const ctx = setupTest();
  const facts = { ...ctx.facts, isInterrupted: true };
  const later = [ctx.build('new-1', 0)];
  const waited = [ctx.build('old-1', 0), ctx.build('new-1', 0)];

  expect([pickUnread(later, facts), pickUnread(waited, facts)]).toStrictEqual([
    { kind: 'leave' },
    { kind: 'open', messages: waited },
  ]);
});
