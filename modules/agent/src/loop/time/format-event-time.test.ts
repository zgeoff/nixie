import { expect, test } from 'bun:test';
import { formatEventTime } from './format-event-time.ts';

test.each([
  { at: '2025-10-13T23:03:00Z', zone: 'Australia/Sydney', text: 'Tue 14 Oct, 10:03, Sydney' },
  { at: '2026-09-02T14:05:00Z', zone: 'America/New_York', text: 'Wed 2 Sept, 10:05, New York' },
])('it writes $at in $zone as $text', (row) => {
  expect(formatEventTime(Date.parse(row.at), row.zone)).toBe(row.text);
});
