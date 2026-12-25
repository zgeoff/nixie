import { expect, test } from 'bun:test';
import { manualClock } from '@heynixie/kernel/test-utils';
import { createSitePauses } from './create-site-pauses.ts';

function setupTest() {
  const clock = manualClock(1_000_000);

  return { clock, pauses: createSitePauses(clock, { pauseMs: 30_000, mostPauseMs: 300_000 }) };
}

test('it reads no pause for a site that has none', () => {
  const ctx = setupTest();

  expect(ctx.pauses.readEndMs('tides.test')).toBeNull();
});

test('it caps a pause at the longest', () => {
  const ctx = setupTest();

  ctx.pauses.set('tides.test', 900_000);

  expect(ctx.pauses.readEndMs('tides.test')).toBe(1_300_000);
});

test('it pauses for the usual time when the site names none', () => {
  const ctx = setupTest();

  ctx.pauses.set('tides.test', null);

  expect(ctx.pauses.readEndMs('tides.test')).toBe(1_030_000);
});

test('it sets no pause for a wait of 0', () => {
  const ctx = setupTest();

  ctx.pauses.set('tides.test', 0);

  expect(ctx.pauses.readEndMs('tides.test')).toBeNull();
});

test('it ends a pause at its time', () => {
  const ctx = setupTest();

  ctx.pauses.set('tides.test', 10_000);
  ctx.clock.advance(10_000);

  expect(ctx.pauses.readEndMs('tides.test')).toBeNull();
});

test('it never shortens a pause that is set already', () => {
  const ctx = setupTest();

  ctx.pauses.set('tides.test', 20_000);
  ctx.pauses.set('tides.test', 5000);

  expect(ctx.pauses.readEndMs('tides.test')).toBe(1_020_000);
});

test('it keeps the pause of one site apart from another', () => {
  const ctx = setupTest();

  ctx.pauses.set('tides.test', 20_000);

  expect(ctx.pauses.readEndMs('gulls.test')).toBeNull();
});

test('it ends every pause when they are cleared', () => {
  const ctx = setupTest();

  ctx.pauses.set('tides.test', 20_000);
  ctx.pauses.set('gulls.test', 20_000);
  ctx.pauses.clear();

  expect([ctx.pauses.readEndMs('tides.test'), ctx.pauses.readEndMs('gulls.test')]).toStrictEqual([
    null,
    null,
  ]);
});
