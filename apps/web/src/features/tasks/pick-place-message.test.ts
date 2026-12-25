import { expect, test } from 'bun:test';
import { pickPlaceMessage } from './pick-place-message.ts';

test.each([
  ['at-200', 'm-2'],
  ['at-250', 'm-2'],
  ['at-50', 'm-3'],
  ['at-soon', null],
  ['at-', null],
  ['', null],
])('it picks the last message that had come by the time in %p', (hash, messageID) => {
  const entries = [
    { messageID: 'm-1', atMs: 100 },
    { messageID: 'm-2', atMs: 200 },
    { messageID: 'm-3', atMs: 300 },
  ];

  expect(pickPlaceMessage(entries, hash)).toBe(messageID);
});
