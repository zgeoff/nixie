import { expect, test } from 'bun:test';
import { pickToldCount } from './pick-told-count.ts';

test.each([
  { state: 'asked', told: 3 },
  { state: 'failed', told: 3 },
  { state: 'refused', told: 3 },
  { state: 'sent', told: 2 },
  { state: 'held', told: 2 },
  { state: 'nothing', told: 2 },
] as const)('it says $told after a push that is $state', (row) => {
  expect(pickToldCount({ state: row.state, noticeCount: 3 }, 2)).toBe(row.told);
});

test('it says what the browser shows when nothing was pushed to it', () => {
  expect(pickToldCount(null, null)).toBeNull();
});
