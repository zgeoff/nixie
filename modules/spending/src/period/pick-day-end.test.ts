import { expect, test } from 'bun:test';
import { pickDayEnd } from './pick-day-end.ts';

test.each([
  ['a day in UTC', '2026-11-04T10:00:00Z', 'UTC', '2026-11-05T00:00:00.000Z'],
  ['a day that just began', '2026-11-04T00:00:00Z', 'UTC', '2026-11-05T00:00:00.000Z'],
  ['a day about to end', '2026-11-04T23:59:59Z', 'UTC', '2026-11-05T00:00:00.000Z'],
  ['a zone a minute ahead of UTC', '2026-11-04T10:00:00Z', '+00:01', '2026-11-04T23:59:00.000Z'],
  ['a zone ahead of UTC', '2026-11-04T15:00:00Z', 'Asia/Kathmandu', '2026-11-04T18:15:00.000Z'],
  [
    'a day of 25 hours, from its start',
    '2026-11-01T04:00:00Z',
    'America/New_York',
    '2026-11-02T05:00:00.000Z',
  ],
  [
    'a day of 23 hours, from its start',
    '2026-03-08T05:00:00Z',
    'America/New_York',
    '2026-03-09T04:00:00.000Z',
  ],
])('it picks the end of %s', (_name, at, zone, end) => {
  const endsAtMs = pickDayEnd(Date.parse(at), zone);

  expect(new Date(endsAtMs).toISOString()).toBe(end);
});
