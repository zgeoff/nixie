import { expect, test } from 'bun:test';
import { startTestHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import { createTimerParts } from '../create-timer-parts.ts';
import { buildGardenFeature, recordDelivery } from '../test-utils/build-garden-feature.ts';

async function setupTest(workers: 'running' | 'manual') {
  const garden = buildGardenFeature();

  const jammed = new Set<string>();

  const scheduled = createTimerParts({
    handlers: {
      garden: garden.handler(recordDelivery),
      jamming: garden.handler((tx, due) =>
        jammed.has(due.key)
          ? Promise.resolve({ kind: 'retry', reason: 'the hose is jammed' })
          : recordDelivery(tx, due),
      ),
      busy: garden.handler(() => Promise.resolve({ kind: 'wait' })),
      frozen: garden.handler(() => Promise.resolve({ kind: 'retry', reason: 'the bed is frozen' })),
    },
  });

  const testHost = await startTestHost({ features: [scheduled.feature, garden.feature], workers });

  await waitForQuiet();

  return {
    jammed,
    arm: async (topic: string, timers: readonly (readonly [key: string, dueAtMs: number])[]) => {
      await testHost.write(scheduled.feature, async (tx) => {
        for (const [key, dueAtMs] of timers) {
          await scheduled.timers.at(tx.wired, { key, topic, dueAtMs, payload: {} });
        }
      });

      await waitForQuiet();
    },
    runWork: () => testHost.runWorker('timers.due-timers'),
    readAttempts: async (key: string) => {
      const row = await testHost.read(scheduled.feature, (tx) =>
        tx.db
          .selectFrom('timers_timers')
          .select('attempts')
          .where('key', '=', key)
          .executeTakeFirst(),
      );

      return row?.attempts;
    },
    readDeliveredKeys: async () => {
      const deliveries = await testHost.read(garden.feature, (tx) => garden.readDeliveries(tx));

      return deliveries.map((delivery) => delivery.key);
    },
    advance: async (durationMs: number) => {
      testHost.clock.advance(durationMs);

      await waitForQuiet();
    },
  };
}

test('it returns the next try of the earliest timer whose topic has a handler', async () => {
  const ctx = await setupTest('manual');

  await ctx.arm('unhandled', [['unhandled/a1', 1000]]);

  await ctx.arm('garden', [
    ['garden/a1', 9000],
    ['garden/a2', 7000],
  ]);

  const nextAtMs = await ctx.runWork();

  expect(nextAtMs).toBe(7000);
});

test('it returns the retry of a timer the work deferred', async () => {
  const ctx = await setupTest('manual');

  await ctx.arm('frozen', [['frozen/a1', 0]]);

  const nextAtMs = await ctx.runWork();

  expect(nextAtMs).toBe(60_000);
});

test('it returns no due time when no timer is pending', async () => {
  const ctx = await setupTest('manual');

  await ctx.arm('garden', [['garden/a1', 0]]);

  const nextAtMs = await ctx.runWork();

  expect(nextAtMs).toBeNull();
});

test('it delivers a due timer, with the clock still, once the commit that set it lands', async () => {
  const ctx = await setupTest('running');

  await ctx.arm('garden', [['garden/a1', 0]]);

  const delivered = await ctx.readDeliveredKeys();

  expect(delivered).toStrictEqual(['garden/a1']);
});

test('it delivers a timer at its due time, and not before', async () => {
  const ctx = await setupTest('running');

  await ctx.arm('garden', [['garden/a1', 5000]]);
  await ctx.advance(4999);

  const before = await ctx.readDeliveredKeys();

  await ctx.advance(1);

  const after = await ctx.readDeliveredKeys();

  expect({ before, after }).toStrictEqual({ before: [], after: ['garden/a1'] });
});

test('it delivers more due timers than one round of work takes, with the clock still', async () => {
  const ctx = await setupTest('running');

  const keys = Array.from({ length: 101 }, (_, index) => `garden/${String(index)}`);

  await ctx.arm(
    'garden',
    keys.map((key) => [key, 0] as const),
  );

  const delivered = await ctx.readDeliveredKeys();

  expect(delivered).toIncludeSameMembers(keys);
});

test('it returns a minute from now for a time that waits, and counts no try', async () => {
  const ctx = await setupTest('manual');

  await ctx.arm('busy', [['busy/a1', 0]]);

  const nextAtMs = await ctx.runWork();

  expect({ nextAtMs, attempts: await ctx.readAttempts('busy/a1') }).toStrictEqual({
    nextAtMs: 60_000,
    attempts: 0,
  });
});

test('it delivers the times that can come in the order they were due, one that failed before too', async () => {
  const ctx = await setupTest('manual');

  ctx.jammed.add('jamming/older');

  await ctx.arm('jamming', [
    ['jamming/older', 1000],
    ['jamming/newer', 5000],
  ]);

  await ctx.advance(1000);
  await ctx.runWork();

  ctx.jammed.clear();

  await ctx.advance(600_000);
  await ctx.runWork();

  const delivered = await ctx.readDeliveredKeys();

  expect(delivered).toStrictEqual(['jamming/older', 'jamming/newer']);
});
