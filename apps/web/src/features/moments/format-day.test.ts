import { expect, test } from 'bun:test';
import { formatDay } from './format-day.ts';

test('it writes the day without the time', () => {
  const atMs = Date.UTC(2026, 9, 4, 12);

  expect(formatDay(atMs)).toBe(
    new Date(atMs).toLocaleDateString(undefined, { dateStyle: 'medium' }),
  );
});
