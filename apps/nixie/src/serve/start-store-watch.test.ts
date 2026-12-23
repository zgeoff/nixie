import { expect, onTestFinished, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import { createFakeClock } from '@zgeoff/testing/clock';
import { startStoreWatch } from './start-store-watch.ts';

function setupTest() {
  const clock = createFakeClock({ startMs: 1000 });
  const reads: PromiseWithResolvers<number>[] = [];

  return {
    clock,
    reads,
    start: async () => {
      const watch = await startStoreWatch({
        clock,
        readHeadSeq: () => {
          const read = Promise.withResolvers<number>();

          reads.push(read);

          return read.promise;
        },
      });

      onTestFinished(watch.stop);

      return watch;
    },
  };
}

test('it is ready once the store reads', async () => {
  const ctx = setupTest();
  const starting = ctx.start();

  ctx.reads[0]?.resolve(7);

  const watch = await starting;

  expect(watch.health.readStatus()).toBe('ready');
});

test('it is unready within 5 seconds of the store failing, and ready again once it reads', async () => {
  const ctx = setupTest();
  const starting = ctx.start();

  ctx.reads[0]?.resolve(7);

  const watch = await starting;

  await waitFor(() => {
    expect(ctx.clock.countPending()).toBe(1);
  });

  ctx.clock.advance(5000);

  await waitFor(() => {
    expect(ctx.reads).toHaveLength(2);
  });

  ctx.reads[1]?.reject(new Error('the disk is gone'));

  await waitFor(() => {
    expect(watch.health.readStatus()).toBe('unready');
  });

  await waitFor(() => {
    expect(ctx.clock.countPending()).toBe(1);
  });

  ctx.clock.advance(5000);

  await waitFor(() => {
    expect(ctx.reads).toHaveLength(3);
  });

  ctx.reads[2]?.resolve(8);

  await waitFor(() => {
    expect(watch.health.readStatus()).toBe('ready');
  });
});

test('it is unready once a read takes 2 seconds, and starts no other until that one ends', async () => {
  const ctx = setupTest();
  const starting = ctx.start();

  ctx.clock.advance(2000);

  const watch = await starting;

  ctx.clock.advance(60_000);

  expect({ status: watch.health.readStatus(), reads: ctx.reads.length }).toStrictEqual({
    status: 'unready',
    reads: 1,
  });
});
