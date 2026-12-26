import { expect, test } from 'bun:test';
import { createTapLimits } from './create-tap-limits.ts';

test('it lets one tap a second through from a region, and counts each region alone', () => {
  const limits = createTapLimits();

  expect([
    limits.take('scn-hall/pond', 0),
    limits.take('scn-hall/pond', 999),
    limits.take('scn-hall/note', 999),
    limits.take('scn-hall/pond', 1000),
  ]).toStrictEqual([true, false, true, true]);
});

test('it lets 30 taps a minute through from a region', () => {
  const limits = createTapLimits();

  const taken = Array.from({ length: 31 }, (_unused, index) =>
    limits.take('scn-hall/pond', index * 1000),
  );

  expect([
    taken.filter(Boolean).length,
    limits.take('scn-hall/pond', 59_999),
    limits.take('scn-hall/pond', 60_000),
  ]).toStrictEqual([30, false, true]);
});
