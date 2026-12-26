import { expect, test } from 'bun:test';
import { pickBatch } from './pick-batch.ts';
import type { UnreadMessage } from './types.ts';

function setupTest() {
  return {
    build: (messageID: string, rest: Partial<UnreadMessage> = {}): UnreadMessage => ({
      messageID,
      seq: 1,
      atMs: 0,
      from: 'owner',
      text: 'Hi.',
      source: { type: 'threads.message', id: messageID },
      wakesAtMs: 0,
      isFromUser: true,
      endsBatch: false,
      ...rest,
    }),
  };
}

test('it cuts the batch after an unread brief, so a message behind it waits for the next turn', () => {
  const ctx = setupTest();
  const first = ctx.build('first');
  const brief = ctx.build('brief', { endsBatch: true });

  expect(pickBatch([first, brief, ctx.build('behind')], 64)).toStrictEqual({
    messages: [first, brief],
    isEnded: true,
  });
});

test('it keeps every message of a batch that holds no brief, up to the batch limit', () => {
  const ctx = setupTest();
  const unread = [ctx.build('one'), ctx.build('two'), ctx.build('three')];

  expect(pickBatch(unread, 2)).toStrictEqual({
    messages: unread.slice(0, 2),
    isEnded: false,
  });
});

test('it applies the batch limit to the messages before a brief', () => {
  const ctx = setupTest();
  const unread = [ctx.build('one'), ctx.build('two'), ctx.build('brief', { endsBatch: true })];

  expect(pickBatch(unread, 2)).toStrictEqual({
    messages: unread.slice(0, 2),
    isEnded: false,
  });
});

test('it counts no event and no message whose words are gone, and takes those behind a full batch', () => {
  const ctx = setupTest();

  const unread = [
    ctx.build('event', { messageType: 'events' }),
    ctx.build('one'),
    ctx.build('forgotten', { text: null, endsBatch: true }),
    ctx.build('two'),
  ];

  expect(pickBatch(unread, 1)).toStrictEqual({
    messages: unread.slice(0, 3),
    isEnded: false,
  });
});

test('it takes the message that wakes the thread for a brief that wakes nobody, and none behind it', () => {
  const ctx = setupTest();

  const unread = [
    ctx.build('brief', { endsBatch: true, wakesAtMs: null }),
    ctx.build('time'),
    ctx.build('behind'),
  ];

  expect(pickBatch(unread, 64)).toStrictEqual({ messages: unread.slice(0, 2), isEnded: true });
});

test('it takes the events right behind the end of a batch, and nothing after them', () => {
  const ctx = setupTest();

  const unread = [
    ctx.build('brief', { endsBatch: true }),
    ctx.build('event', { messageType: 'events', wakesAtMs: null }),
    ctx.build('behind'),
    ctx.build('later event', { messageType: 'events', wakesAtMs: null }),
  ];

  expect(pickBatch(unread, 64)).toStrictEqual({ messages: unread.slice(0, 2), isEnded: true });
});

test('it ends the batch before a message whose pictures do not fit', () => {
  const ctx = setupTest();
  const one = ctx.build('one');
  const unread = [one, ctx.build('two'), ctx.build('three')];

  expect(pickBatch(unread, 64, new Set(['one', 'three']))).toStrictEqual({
    messages: [one],
    isEnded: true,
  });
});
