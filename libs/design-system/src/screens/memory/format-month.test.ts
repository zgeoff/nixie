import { expect, test } from 'bun:test';
import { formatMonth } from './format-month.ts';

test('it gives the month alone', () => {
  expect(formatMonth('2026-05-04')).toBe('May');
});
