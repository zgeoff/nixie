import { expect, test } from 'bun:test';
import { formatNoRoom } from './format-no-room.ts';

test.each([
  [
    { period: 'day' as const, resetsOn: '2031-11-04', today: '2031-11-03' },
    'Calls have stopped until 4 November, because of their allowance for the day. The Spending page says more.',
  ],
  [
    { period: 'month' as const, resetsOn: '2032-01-01', today: '2031-12-28' },
    'Calls have stopped until 1 January 2032, because of their allowance for the month. The Spending page says more.',
  ],
  [
    { period: 'week' as const, resetsOn: null, today: '2031-12-28' },
    "Calls have stopped, and a new day won't start them again. The Spending page says why and what to do.",
  ],
])('it says when calls work again for %j', (room, words) => {
  expect(formatNoRoom(room)).toBe(words);
});
