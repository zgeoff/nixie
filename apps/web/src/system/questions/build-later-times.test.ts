import { expect, test } from 'bun:test';
import { buildLaterTimes } from './build-later-times.ts';

test.each([
  ['14:00', '2031-05-09T04:00:00Z', 'This evening', '2031-05-09T08:00:00Z'],
  ['20:00', '2031-05-09T10:00:00Z', 'Tomorrow evening', '2031-05-10T08:00:00Z'],
])(
  'it names the day of the evening still ahead at %s in Sydney',
  (_clock, nowText, label, eveningText) => {
    const nowMs = Date.parse(nowText);

    expect(buildLaterTimes(nowMs, 'Australia/Sydney')).toStrictEqual([
      { label: 'In 1 hour', atMs: Date.parse(nowText) + 3_600_000 },
      { label, atMs: Date.parse(eveningText) },
      { label: 'Tomorrow morning', atMs: Date.parse('2031-05-09T22:00:00Z') },
    ]);
  },
);

test('it reads tomorrow on the zone clock when the day there is ahead of UTC', () => {
  const nowMs = Date.parse('2031-05-09T15:00:00Z');

  expect(buildLaterTimes(nowMs, 'Australia/Sydney')).toStrictEqual([
    { label: 'In 1 hour', atMs: Date.parse('2031-05-09T16:00:00Z') },
    { label: 'This evening', atMs: Date.parse('2031-05-10T08:00:00Z') },
    { label: 'Tomorrow morning', atMs: Date.parse('2031-05-10T22:00:00Z') },
  ]);
});

test('it offers the times that the app sets', () => {
  const nowMs = Date.parse('2031-05-09T04:00:00Z');
  const settings = { afterMinutes: 90, eveningAt: '19:30', morningAt: '06:45' };

  expect(buildLaterTimes(nowMs, 'Australia/Sydney', settings)).toStrictEqual([
    { label: 'In 90 minutes', atMs: Date.parse('2031-05-09T05:30:00Z') },
    { label: 'This evening', atMs: Date.parse('2031-05-09T09:30:00Z') },
    { label: 'Tomorrow morning', atMs: Date.parse('2031-05-09T20:45:00Z') },
  ]);
});

test.each(['8:00', '24:00', '18:60', '18:00:00'])('it refuses %s as a time of day', (eveningAt) => {
  const settings = { afterMinutes: 60, eveningAt, morningAt: '08:00' };

  expect(() => buildLaterTimes(0, 'UTC', settings)).toThrow();
});
