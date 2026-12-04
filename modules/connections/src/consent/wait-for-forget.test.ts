import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { readConnectionRowByID } from '../connection/read-connection-rows';
import { startGoogleConnections } from '../test-utils/start-google-connections';
import type { ConnectionRow } from '../types';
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
      waitForForget({
        context: { log: ctx.log, clock: ctx.clock, forgetWaitMs: 200 },
        readRow: () => readConnectionRowByID(ctx.log, row.connection_id),
      }),
    startWaitWith: (readRow: () => Promise<ConnectionRow | null>) =>
      waitForForget({
        context: { log: ctx.log, clock: ctx.clock, forgetWaitMs: 200 },
        readRow,
      }),
  };
}

test('it resolves true when a commit finishes the forget', async () => {
  const ctx = await setupTest();

  const waiting = ctx.startWait();

  await waitFor(() => {
    expect(ctx.clock.countPending()).toBe(2);
  });

  await ctx.runner.finishOpen();

  const result = await waiting;

  expect(result).toBe(true);
});

test('it resolves false when the deadline passes with no commit that finishes the forget', async () => {
  const ctx = await setupTest();

  const waiting = ctx.startWait();

  await waitFor(() => {
    expect(ctx.clock.countPending()).toBe(2);
  });

  ctx.clock.advance(201);

  const result = await waiting;

  expect(result).toBe(false);
});

test('it stays pending while a commit leaves the forget unfinished', async () => {
  const ctx = await setupTest();

  const waiting = ctx.startWait();

  await waitFor(() => {
    expect(ctx.clock.countPending()).toBe(2);
  });

  await ctx.start('session-a');

  await waitFor(() => {
    expect(ctx.clock.countPending()).toBe(2);
  });

  const result = await Promise.race([waiting, Promise.resolve('pending')]);

  ctx.clock.advance(201);

  await waiting;

  expect(result).toBe('pending');
});

test('it resolves true when a commit lands during a read that returns stale data at the deadline', async () => {
  const ctx = await setupTest();

  const firstRead = Promise.withResolvers<ConnectionRow | null>();
  const reads = { count: 0 };

  const waiting = ctx.startWaitWith(() => {
    reads.count += 1;

    return reads.count === 1 ? firstRead.promise : Promise.resolve(null);
  });

  await waitFor(() => {
    expect(reads.count).toBe(1);
  });

  const [stale] = await ctx.readRows();

  ctx.clock.advance(199);

  await ctx.start('session-a');

  ctx.clock.advance(1);
  firstRead.resolve(stale ?? null);

  const result = await waiting;

  expect(result).toBe(true);
});
