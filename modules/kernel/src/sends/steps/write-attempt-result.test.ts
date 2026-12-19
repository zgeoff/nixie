import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { startTestHost } from '../../test-utils/start-test-host.ts';
import { buildTestTower } from '../test-utils/build-test-tower.ts';
import type { Belfry } from '../test-utils/build-test-tower.ts';

async function setupTest() {
  const belfry: Belfry = { isBellUp: true, basis: 'v1', ring: () => Promise.resolve('dong') };

  const testHost = await startTestHost({ features: [buildTestTower(belfry)] });

  return {
    ...testHost,
    belfry,
    ring: async (tune: string) => {
      const sending = await testHost.capability().actUnchecked('bell.ring', { tune });

      invariant(sending.kind === 'sending', `the ring ended ${sending.kind}`);

      return sending.actionID;
    },
    readNotice: async () => {
      testHost.clock.advance(60_000);

      await waitFor(async () => {
        await testHost.runWorker('kernel.due');

        expect(testHost.notices).toHaveLength(1);
      });

      return testHost.notices[0]?.result;
    },
  };
}

test('it records the answer of an attempt that was out when its operation went with the operation it began with, and tells the caller', async () => {
  const ctx = await setupTest();

  const started = Promise.withResolvers<undefined>();
  const rung = Promise.withResolvers<string>();

  ctx.belfry.ring = () => {
    started.resolve(undefined);

    return rung.promise;
  };

  const actionID = await ctx.ring('evensong');

  await started.promise;

  ctx.belfry.isBellUp = false;

  rung.resolve('dong');

  const heard = await ctx.readNotice();

  expect(heard).toStrictEqual({ kind: 'done', actionID, value: 'dong', sources: [] });
});
