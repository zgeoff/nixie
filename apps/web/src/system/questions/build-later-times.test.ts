import { expect, test } from 'bun:test';
import { buildLaterTimes } from './build-later-times.ts';

test.each([
  [14, 'This evening', new Date(2031, 4, 9, 18)],
  [20, 'Tomorrow evening', new Date(2031, 4, 10, 18)],
] as const)("it offers an evening still ahead at %d o'clock", (hour, label, evening) => {
  const now = new Date(2031, 4, 9, hour);

  expect(buildLaterTimes(now)).toStrictEqual([
    { label: 'In an hour', atMs: now.getTime() + 3_600_000 },
    { label, atMs: evening.getTime() },
    { label: 'Tomorrow morning', atMs: new Date(2031, 4, 10, 9).getTime() },
  ]);
});
