import { expect, test } from 'bun:test';
import { startTestHost } from '../../test-utils/start-test-host.ts';
import { buildTestTower } from './build-test-tower.ts';
import type { Belfry } from './build-test-tower.ts';

async function setupTest() {
  const belfry: Belfry = { isBellUp: true, basis: 'v1', ring: () => Promise.resolve('dong') };

  const testHost = await startTestHost({ features: [buildTestTower(belfry)], workers: 'running' });

  return {
    ...testHost,
    belfry,
    you: testHost.capability(),
  };
}

test('it rings the bell while the tower keeps it up', async () => {
  const ctx = await setupTest();

  const result = await ctx.you.actUnchecked(
    'bell.ring',
    { tune: 'evensong' },
    { waitForOutcomeMs: 5000 },
  );

  expect(result).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: 'dong',
    sources: [],
  });
});

test('it offers no bell once the tower takes it down', async () => {
  const ctx = await setupTest();

  ctx.belfry.isBellUp = false;

  const result = await ctx.you.actUnchecked('bell.ring', { tune: 'evensong' });

  expect(result).toStrictEqual({ kind: 'unreachable', operation: 'bell.ring' });
});
