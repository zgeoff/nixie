import { expect, test } from 'bun:test';
import { manualClock } from '../test-utils/manual-clock.ts';
import { createPreparesInFlight } from './create-prepares-in-flight.ts';

function setupTest() {
  return { clock: manualClock(0), prepares: createPreparesInFlight() };
}

test('#waitUntilEnded waits for a running prepare, and names none once it ends', async () => {
  const ctx = setupTest();
  const digging = Promise.withResolvers<undefined>();

  ctx.prepares.track('garden.dig', digging.promise);

  const waiting = ctx.prepares.waitUntilEnded(20, ctx.clock);

  const early = await Promise.race([waiting, Promise.resolve('still waiting')]);

  digging.resolve(undefined);

  const abandoned = await waiting;

  expect({ early, abandoned }).toStrictEqual({ early: 'still waiting', abandoned: [] });
});

test('#waitUntilEnded names each prepare still running when the timeout passes', async () => {
  const ctx = setupTest();
  const digging = Promise.withResolvers<undefined>();
  const sowing = Promise.withResolvers<undefined>();

  ctx.prepares.track('garden.dig', digging.promise);
  ctx.prepares.track('garden.sow', sowing.promise);
  sowing.resolve(undefined);

  const waiting = ctx.prepares.waitUntilEnded(20, ctx.clock);

  ctx.clock.advance(20);

  const abandoned = await waiting;

  expect(abandoned).toStrictEqual(['prepare of garden.dig']);
});

test('#waitUntilEnded counts a prepare that failed as ended', async () => {
  const ctx = setupTest();
  const digging = Promise.withResolvers<undefined>();

  ctx.prepares.track('garden.dig', digging.promise);
  digging.reject(new Error('the spade broke'));

  const abandoned = await ctx.prepares.waitUntilEnded(20, ctx.clock);

  expect(abandoned).toStrictEqual([]);
});
