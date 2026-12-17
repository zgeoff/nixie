import { expect, onTestFinished, test } from 'bun:test';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { OutsideWaitError } from '@heynixie/storage';
import { scheduling } from './scheduling.ts';
import { buildGardenFeature, recordDelivery } from './test-utils/build-garden-feature.ts';
import { readTimer } from './timers/read-timer.ts';

async function setupTest() {
  const server = Bun.serve({ port: 0, routes: { '/': new Response('ok') } });

  onTestFinished(() => server.stop(true));

  const garden = buildGardenFeature();

  const scheduled = scheduling({
    handlers: {
      garden: garden.handler(async (tx, due) => {
        await fetch(server.url);

        return recordDelivery(tx, due);
      }),
      lawn: garden.handler(recordDelivery),
    },
  });

  const testHost = await startTestHost({
    features: [scheduled.feature, garden.feature],
    startMs: 1_800_000_000_000,
  });

  return {
    arm: (key: string, topic: string) =>
      testHost.write(scheduled.feature, (tx) =>
        scheduled.timers.at(tx.wired, { key, topic, dueAtMs: 1_800_000_000_000, payload: {} }),
      ),
    runPass: async () => {
      testHost.clock.advance(1000);

      await testHost.runWorker('scheduling.due-timers');
    },
    readTimer: (key: string) => testHost.read(scheduled.feature, (tx) => readTimer(tx.db, key)),
    readDeliveries: () => testHost.read(garden.feature, (tx) => garden.readDeliveries(tx)),
  };
}

test('it backs off a handler that awaits a fetch while it writes, still delivers others in the pass, and reports the refused write', async () => {
  const ctx = await setupTest();

  await ctx.arm('garden/a1', 'garden');
  await ctx.arm('lawn/b2', 'lawn');

  const [pass] = await Promise.allSettled([ctx.runPass()]);
  const deliveries = await ctx.readDeliveries();
  const timer = await ctx.readTimer('garden/a1');

  expect(deliveries).toStrictEqual([
    { key: 'lawn/b2', attempt: 1, dueAtMs: 1_800_000_000_000, payload: '{}' },
  ]);

  expect(timer).toMatchObject({ state: 'pending', attempts: 1 });

  expect(pass).toMatchObject({
    status: 'rejected',
    reason: { errors: [expect.any(OutsideWaitError)] },
  });
});
