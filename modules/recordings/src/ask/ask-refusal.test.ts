import { expect, test } from 'bun:test';
import { describeAskRefusal } from './ask-refusal.ts';

test.each([
  [
    { period: 'day', today: '2026-11-04', resetsOn: '2026-11-05' },
    'Listening to recordings has stopped until 5 November, because of its allowance for the day. The Spending page says more.',
  ],
  [
    { period: 'week', today: '2026-11-04', resetsOn: '2026-11-09' },
    'Listening to recordings has stopped until 9 November, because of its allowance for the week. The Spending page says more.',
  ],
  [
    { period: 'month', today: '2026-12-31', resetsOn: '2027-01-01' },
    'Listening to recordings has stopped until 1 January 2027, because of its allowance for the month. The Spending page says more.',
  ],
  [
    { period: 'day', today: '2026-11-04', resetsOn: null },
    "Listening to recordings has stopped, and a new day won't start it again. The Spending page says why and what to do.",
  ],
] as const)('it words an allowance with no room for %p', (room, sentence) => {
  expect(describeAskRefusal({ kind: 'no-room', ...room })).toBe(sentence);
});
