import { expect, test } from 'bun:test';
import { pickPlaceMessage } from './pick-place-message.ts';

test.each([
  { atMs: 200, hasEarlier: true, messageID: 'm-2' },
  { atMs: 250, hasEarlier: true, messageID: 'm-2' },
  { atMs: 50, hasEarlier: true, messageID: null },
  { atMs: 50, hasEarlier: false, messageID: 'm-1' },
])('it picks $messageID for the time $atMs, with earlier messages to load: $hasEarlier', (row) => {
  const entries = [
    { messageID: 'm-1', atMs: 100 },
    { messageID: 'm-2', atMs: 200 },
    { messageID: 'm-3', atMs: 300 },
  ];

  const messageID = pickPlaceMessage({ entries, hasEarlier: row.hasEarlier }, row.atMs);

  expect(messageID).toBe(row.messageID);
});

test('it picks nothing in a thread with no message', () => {
  expect(pickPlaceMessage({ entries: [], hasEarlier: false }, 200)).toBeNull();
});
