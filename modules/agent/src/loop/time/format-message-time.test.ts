import { expect, test } from 'bun:test';
import { formatMessageTime } from './format-message-time.ts';

test.each([
  {
    title: 'the send time in the zone given',
    atMs: Date.parse('2026-10-13T13:05:00Z'),
    zone: 'Europe/London',
    nowMs: Date.parse('2026-10-13T15:00:00Z'),
    text: 'Tue 13 Oct, 14:05, London',
  },
  {
    title: 'the send time in UTC when the zone is one this runtime does not know',
    atMs: Date.parse('2026-10-13T03:05:00Z'),
    zone: 'Atlantis/Poseidonia',
    nowMs: Date.parse('2026-10-13T05:00:00Z'),
    text: 'Tue 13 Oct, 03:05, UTC',
  },
  {
    title: 'the year of a message sent in a past year',
    atMs: Date.parse('2025-10-14T03:05:00Z'),
    zone: 'Australia/Sydney',
    nowMs: Date.parse('2026-10-13T05:00:00Z'),
    text: 'Tue 14 Oct 2025, 14:05, Sydney',
  },
  {
    title:
      'no year for a message sent this year in its zone, though UTC was still in the year before',
    atMs: Date.parse('2025-12-31T13:30:00Z'),
    zone: 'Australia/Sydney',
    nowMs: Date.parse('2026-10-13T05:00:00Z'),
    text: 'Thu 1 Jan, 00:30, Sydney',
  },
  {
    title: 'the year of this year when no year is taken as known',
    atMs: Date.parse('2026-10-13T13:05:00Z'),
    zone: 'Europe/London',
    nowMs: null,
    text: 'Tue 13 Oct 2026, 14:05, London',
  },
  {
    title: 'a zone whose city has a space, with the space',
    atMs: Date.parse('2026-10-13T18:05:00Z'),
    zone: 'America/New_York',
    nowMs: Date.parse('2026-10-13T20:00:00Z'),
    text: 'Tue 13 Oct, 14:05, New York',
  },
])('it formats $title', (row) => {
  expect(formatMessageTime(row.atMs, row.zone, row.nowMs)).toBe(row.text);
});
