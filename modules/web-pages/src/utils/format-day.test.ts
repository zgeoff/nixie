import { expect, test } from 'bun:test';
import { formatDay } from './format-day.ts';

test('it names a date by its day and month', () => {
  expect(formatDay('2026-11-04')).toBe('4 November');
});
