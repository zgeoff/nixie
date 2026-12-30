import { expect, test } from 'bun:test';
import { collectLeftBehind } from './collect-left-behind.ts';
import type { UnreadMessage } from './types.ts';

function setupTest() {
  return {
    // A message at place 5 of the log that wakes nobody.
    message: {
      messageID: 'message-1',
      seq: 5,
      atMs: 0,
      from: 'owner',
      text: 'The seeds shipped.',
      source: { type: 'threads.message', id: 'message-1' },
      wakesAtMs: null,
      isFromUser: false,
      endsBatch: false,
    } satisfies UnreadMessage,
  };
}

test.each([
  { title: 'had no room', facts: {}, leftBeforeSeq: 9, count: 1 },
  { title: 'came after the full request', facts: {}, leftBeforeSeq: 3, count: 0 },
  {
    title: 'has a time to wake the thread',
    facts: { wakesAtMs: 50 },
    leftBeforeSeq: 9,
    count: 0,
  },
  {
    title: 'passed the wake limit',
    facts: { wakeLimitReached: true as const },
    leftBeforeSeq: 9,
    count: 0,
  },
  { title: 'is a brief', facts: { endsBatch: true }, leftBeforeSeq: 9, count: 0 },
  { title: 'is news', facts: { messageType: 'events' }, leftBeforeSeq: 9, count: 0 },
  { title: 'was forgotten', facts: { text: null }, leftBeforeSeq: 9, count: 0 },
])('it gives $count messages for one that $title', (row) => {
  const ctx = setupTest();
  const message = { ...ctx.message, ...row.facts };
  const expected = row.count === 0 ? [] : [message];

  expect(collectLeftBehind([message], row.leftBeforeSeq)).toStrictEqual(expected);
});

test.each([
  {
    title: 'is behind one set for a later time',
    first: { wakesAtMs: 150 },
    count: 1,
  },
  { title: 'is behind a brief', first: { endsBatch: true }, count: 0 },
])('it gives $count messages for one that $title', (row) => {
  const ctx = setupTest();
  const first = { ...ctx.message, messageID: 'message-0', seq: 4, ...row.first };
  const expected = row.count === 0 ? [] : [ctx.message];

  expect(collectLeftBehind([first, ctx.message], 9)).toStrictEqual(expected);
});
