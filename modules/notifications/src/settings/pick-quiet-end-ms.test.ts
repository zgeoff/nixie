import { expect, test } from 'bun:test';
import { pickQuietEndMs } from './pick-quiet-end-ms.ts';

test.each([
  {
    name: 'their end the next morning, late in the evening',
    quietHours: { from: '22:00', until: '07:00' },
    zone: 'UTC',
    now: '2026-03-10T23:30:00Z',
    end: '2026-03-11T07:00:00Z',
  },
  {
    name: 'their end the same morning, after midnight',
    quietHours: { from: '22:00', until: '07:00' },
    zone: 'UTC',
    now: '2026-03-11T02:00:00Z',
    end: '2026-03-11T07:00:00Z',
  },
  {
    name: 'their end at the minute they start',
    quietHours: { from: '22:00', until: '07:00' },
    zone: 'UTC',
    now: '2026-03-10T22:00:00Z',
    end: '2026-03-11T07:00:00Z',
  },
  {
    name: 'their end for hours within one day',
    quietHours: { from: '13:00', until: '14:00' },
    zone: 'UTC',
    now: '2026-03-10T13:20:00Z',
    end: '2026-03-10T14:00:00Z',
  },
  {
    name: 'their end in the zone of the user',
    quietHours: { from: '22:00', until: '07:00' },
    zone: 'Australia/Brisbane',
    now: '2026-03-10T13:00:00Z',
    end: '2026-03-10T21:00:00Z',
  },
  {
    name: 'an end that moves with the clock on the night it goes forward',
    quietHours: { from: '22:00', until: '07:00' },
    zone: 'Europe/London',
    now: '2026-03-28T23:00:00Z',
    end: '2026-03-29T06:00:00Z',
  },
])('it gives $name', (row) => {
  expect(
    pickQuietEndMs({ quietHours: row.quietHours, zone: row.zone, nowMs: Date.parse(row.now) }),
  ).toBe(Date.parse(row.end));
});

test.each([
  { name: 'at noon', quietHours: { from: '22:00', until: '07:00' }, now: '2026-03-10T12:00:00Z' },
  {
    name: 'at the minute they end',
    quietHours: { from: '22:00', until: '07:00' },
    now: '2026-03-11T07:00:00Z',
  },
  { name: 'when there are none', quietHours: null, now: '2026-03-10T23:30:00Z' },
])('it gives null $name', (row) => {
  expect(
    pickQuietEndMs({ quietHours: row.quietHours, zone: 'UTC', nowMs: Date.parse(row.now) }),
  ).toBeNull();
});
