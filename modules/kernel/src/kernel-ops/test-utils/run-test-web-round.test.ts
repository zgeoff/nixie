import { expect, test } from 'bun:test';
import { startTestHost } from '../../test-utils/start-test-host.ts';
import { buildTestGarden } from './build-test-garden.ts';
import { runTestWebRound } from './run-test-web-round.ts';

async function setupTest() {
  const host = await startTestHost({ features: [buildTestGarden({ label: 'a bed' })] });

  return { capability: host.capability(), view: host.capability(undefined, { inspection: true }) };
}

test('it counts each envelope of an action and of its own reads made without inspection', async () => {
  const ctx = await setupTest();

  await ctx.capability.act('garden.plant', { name: 'herbs' });

  const round = await runTestWebRound(ctx.capability, 0);

  expect(round).toStrictEqual({ invalidations: 14, cursor: expect.any(Number) });
});

test('it drops the envelopes of its own inspection reads', async () => {
  const ctx = await setupTest();
  const round = await runTestWebRound(ctx.view, 0);

  expect(round).toStrictEqual({ invalidations: 0, cursor: expect.any(Number) });
});
