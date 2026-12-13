import { expect, onTestFinished, test } from 'bun:test';
import { readRecords } from '@heynixie/log/records';
import { waitForCondition } from '@heynixie/testing';
import { createFakeClock } from '@zgeoff/testing/clock';
import { startTestLog } from '../../test-utils/start-test-log';
import { makeWatchNotifier, watchCloseGraceMs } from './make-watch-notifier';

async function setupTest() {
  const clock = createFakeClock({ startMs: 0 });

  const log = await startTestLog(clock);

  const watches = makeWatchNotifier({
    log,
    definitions: () => ({ snapshotHash: 'sha256:test' }),
    logger: () => {},
  });

  onTestFinished(watches.stop);

  return {
    clock,
    change: watches.onWatchChange,
    stop: watches.stop,
    readChanges: async () => {
      const records = await readRecords(log, {
        afterSequence: 0,
        thread: 'conversation',
        kinds: ['computer.watch_changed'],
      });

      return records.map((entry) => entry.record.payload['isWatched']);
    },
  };
}

test('it keeps one visit through a slow hand-back and announces a later departure', async () => {
  const ctx = await setupTest();

  const handBack = Promise.withResolvers<void>();

  ctx.change(true);
  ctx.change(false, handBack.promise);
  ctx.clock.advance(watchCloseGraceMs * 3);

  await waitForCondition(async () => {
    const changes = await ctx.readChanges();

    return changes.length > 0;
  });

  handBack.resolve();

  await handBack.promise;

  ctx.clock.advance(watchCloseGraceMs - 1);
  ctx.change(true);
  ctx.clock.advance(watchCloseGraceMs);
  ctx.change(false);

  await ctx.stop();

  const changes = await ctx.readChanges();

  expect(changes).toStrictEqual([true, false]);
});

test('it announces an ordinary disconnect even if the next viewer arrives immediately', async () => {
  const ctx = await setupTest();

  ctx.change(true);
  ctx.change(false);
  ctx.change(true);

  await ctx.stop();

  const changes = await ctx.readChanges();

  expect(changes).toStrictEqual([true, false, true]);
});

test('it announces a departure if no viewer returns after a hand-back', async () => {
  const ctx = await setupTest();

  const handBack = Promise.withResolvers<void>();

  ctx.change(true);
  ctx.change(false, handBack.promise);
  handBack.resolve();

  await handBack.promise;

  ctx.clock.advance(watchCloseGraceMs);

  await waitForCondition(async () => {
    const changes = await ctx.readChanges();

    return changes.length === 2;
  });

  const changes = await ctx.readChanges();

  expect(changes).toStrictEqual([true, false]);
});
