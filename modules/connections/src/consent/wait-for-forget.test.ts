import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { startGoogleConnections } from '../test-utils/start-google-connections';
import { waitForForget } from './wait-for-forget';

async function setupTest() {
  const ctx = await startGoogleConnections({ forgetWaitMs: 200 });
  const work = await ctx.connect('code-work');

  invariant(work.kind === 'finished', 'the work consent finishes');

  ctx.effects.crashAt('erasure.revoked');

  await ctx.connections.forgetConnection(work.connection);

  const [row] = await ctx.readRows();

  invariant(row !== undefined, 'the forgotten connection keeps its row');

  return {
    ...ctx,
    startWait: () =>
      waitForForget({ log: ctx.log, clock: ctx.clock, forgetWaitMs: 200 }, row.connection_id),
  };
}

test('it resolves true when a commit finishes the forget', async () => {
  const ctx = await setupTest();

  const waiting = ctx.startWait();

  await waitFor(() => {
    expect(ctx.clock.countPending()).toBe(1);
  });

  await ctx.runner.finishOpen();

  const result = await waiting;

  expect(result).toBe(true);
});

test('it resolves false when the deadline passes with no commit that finishes the forget', async () => {
  const ctx = await setupTest();

  const waiting = ctx.startWait();

  await waitFor(() => {
    expect(ctx.clock.countPending()).toBe(1);
  });

  ctx.clock.advance(201);

  const result = await waiting;

  expect(result).toBe(false);
});

test('it stays pending while a commit leaves the forget unfinished', async () => {
  const ctx = await setupTest();

  const waiting = ctx.startWait();

  await waitFor(() => {
    expect(ctx.clock.countPending()).toBe(1);
  });

  await ctx.start('session-a');

  await waitFor(() => {
    expect(ctx.clock.countPending()).toBe(1);
  });

  const result = await Promise.race([waiting, Promise.resolve('pending')]);

  expect(result).toBe('pending');
});
