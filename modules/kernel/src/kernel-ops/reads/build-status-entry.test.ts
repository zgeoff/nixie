import { expect, test } from 'bun:test';
import { buildMarket } from '../../test-utils/build-market.ts';
import { startTestHost } from '../../test-utils/start-test-host.ts';

async function setupTest() {
  const testHost = await startTestHost({ features: [buildMarket()] });

  return { owner: testHost.capability() };
}

test('it lists each feature nixie left out, with the reason, beside the holds', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('market.open', { name: 'stall', words: ['wave'], extra: 'brings' });

  const status = await ctx.owner.act('kernel.status', {});

  expect(status).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    sources: [],
    value: {
      holds: [],
      failing: [],
      leftOut: [{ name: 'stall', reason: 'a brought feature may not bring others' }],
    },
  });
});

test('it reads the status of a store with nothing held as no holds', async () => {
  const ctx = await setupTest();
  const status = await ctx.owner.act('kernel.status', {});

  expect(status).toMatchObject({ kind: 'done', value: { holds: [], failing: [], leftOut: [] } });
});
