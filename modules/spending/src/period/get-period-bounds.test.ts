import { expect, test } from 'bun:test';
import { getPeriodBounds } from './get-period-bounds.ts';

test.each([
  ['day', '2026-12-31', { from: '2026-12-31', next: '2027-01-01' }],
  ['week', '2026-11-02', { from: '2026-11-02', next: '2026-11-09' }],
  ['week', '2026-11-08', { from: '2026-11-02', next: '2026-11-09' }],
  ['month', '2026-12-25', { from: '2026-12-01', next: '2027-01-01' }],
  ['month', '2028-02-29', { from: '2028-02-01', next: '2028-03-01' }],
] as const)('it finds the %s that %s falls in', (period, date, bounds) => {
  expect(getPeriodBounds(date, period)).toStrictEqual(bounds);
});
