import { expect, test } from 'bun:test';
import { getMonthBounds } from './get-month-bounds.ts';

test('it gives a month up to the start of the next one, across a year', () => {
  expect(getMonthBounds('2026-12')).toStrictEqual({
    fromMs: Date.parse('2026-12-01T00:00:00Z'),
    nextMs: Date.parse('2027-01-01T00:00:00Z'),
  });
});
