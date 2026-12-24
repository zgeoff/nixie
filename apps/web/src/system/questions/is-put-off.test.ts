import { expect, test } from 'bun:test';
import { isPutOff } from './is-put-off.ts';

test.each([
  { laterUntilMs: null, isOff: false },
  { laterUntilMs: 999, isOff: false },
  { laterUntilMs: 1000, isOff: false },
  { laterUntilMs: 1001, isOff: true },
])('it says whether a question put off until $laterUntilMs is still put off at 1000', (row) => {
  expect(isPutOff({ laterUntilMs: row.laterUntilMs }, 1000)).toBe(row.isOff);
});
