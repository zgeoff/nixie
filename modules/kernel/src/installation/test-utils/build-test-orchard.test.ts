import { expect, test } from 'bun:test';
import { startTestHost } from '../../test-utils/start-test-host.ts';
import { buildTestOrchard } from './build-test-orchard.ts';

async function setupTest() {
  const calls = { attempts: 0, probes: 0 };
  const orchard = buildTestOrchard({ calls, failsReset: false });

  const host = await startTestHost({ features: [orchard] });

  return {
    calls,
    capability: host.capability(['orchard.plant', 'orchard.post']),
    readTrees: () =>
      host.read(orchard, (tx) => tx.db.selectFrom('orchard_trees').select(['name']).execute()),
  };
}

test('it plants a tree that its projection keeps', async () => {
  const ctx = await setupTest();

  await ctx.capability.act('orchard.plant', { name: 'quince' });

  const trees = await ctx.readTrees();

  expect(trees).toStrictEqual([{ name: 'quince' }]);
});

test('it queues a send for a post', async () => {
  const ctx = await setupTest();
  const posted = await ctx.capability.act('orchard.post', { text: 'the quince is ripe' });

  expect(posted).toStrictEqual({
    kind: 'sending',
    actionID: expect.any(String),
    sendID: expect.any(String),
    value: null,
    sources: [],
  });
});
