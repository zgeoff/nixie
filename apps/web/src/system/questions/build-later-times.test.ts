import { expect, test } from 'bun:test';
import { buildLaterTimes } from './build-later-times.ts';

test.each([
  ['14:00', '2031-05-09T04:00:00Z', '2031-05-09T08:00:00Z'],
  ['20:00', '2031-05-09T10:00:00Z', '2031-05-10T08:00:00Z'],
])('it offers the evening still ahead at %s in Sydney', (_clock, nowText, eveningText) => {
  const nowMs = Date.parse(nowText);

  expect(buildLaterTimes(nowMs, 'Australia/Sydney')).toStrictEqual([
    { label: 'In 1 hour', atMs: Date.parse(nowText) + 3_600_000 },
    { label: 'This evening', atMs: Date.parse(eveningText) },
    { label: 'Tomorrow morning', atMs: Date.parse('2031-05-09T22:00:00Z') },
  ]);
});

test('it reads tomorrow on the zone clock when the day there is ahead of UTC', () => {
  const nowMs = Date.parse('2031-05-09T15:00:00Z');

  expect(buildLaterTimes(nowMs, 'Australia/Sydney')).toStrictEqual([
    { label: 'In 1 hour', atMs: Date.parse('2031-05-09T16:00:00Z') },
    { label: 'This evening', atMs: Date.parse('2031-05-10T08:00:00Z') },
    { label: 'Tomorrow morning', atMs: Date.parse('2031-05-10T22:00:00Z') },
  ]);
});
