import { expect, test } from 'bun:test';
import { hasLeftBehind } from './has-left-behind.ts';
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
  { title: 'had no room', facts: {}, leftBeforeSeq: 9, isLeft: true },
  { title: 'came after the full request', facts: {}, leftBeforeSeq: 3, isLeft: false },
  { title: 'wakes the thread itself', facts: { wakesAtMs: 50 }, leftBeforeSeq: 9, isLeft: false },
  { title: 'waits for its time', facts: { wakesAtMs: 150 }, leftBeforeSeq: 9, isLeft: false },
  { title: 'is a brief', facts: { endsBatch: true }, leftBeforeSeq: 9, isLeft: false },
  { title: 'was forgotten', facts: { text: null }, leftBeforeSeq: 9, isLeft: false },
])('it answers $isLeft for a message that $title', (row) => {
  const ctx = setupTest();

  const isLeft = hasLeftBehind([{ ...ctx.message, ...row.facts }], {
    nowMs: 100,
    leftBeforeSeq: row.leftBeforeSeq,
  });

  expect(isLeft).toBe(row.isLeft);
});
