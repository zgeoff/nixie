import { expect, test } from 'bun:test';
import { formatClockText } from './format-clock-text.ts';

test.each([
  { zone: 'Europe/Paris', atMs: Date.UTC(2027, 2, 9, 8, 30), text: "It's 09:30." },
  { zone: 'Australia/Sydney', atMs: Date.UTC(2027, 2, 9, 8, 30), text: "It's 19:30." },
  { zone: 'Europe/Paris', atMs: Date.UTC(2027, 2, 8, 23, 5), text: "It's 00:05." },
  { zone: 'UTC', atMs: Date.UTC(2027, 2, 9, 17, 0), text: "It's 17:00." },
])('it gives the time in $zone on a 24-hour clock as $text', (row) => {
  expect(formatClockText(row.atMs, row.zone)).toBe(row.text);
});
