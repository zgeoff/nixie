import { expect, test } from 'bun:test';
import { formatDate } from './format-date.ts';

test('it gives the day and the month', () => {
  expect(formatDate('2026-05-04')).toBe('4 May');
});
