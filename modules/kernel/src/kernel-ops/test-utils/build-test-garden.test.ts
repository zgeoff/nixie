import { expect, test } from 'bun:test';
import { startTestHost } from '../../test-utils/start-test-host.ts';
import { buildTestGarden } from './build-test-garden.ts';

async function setupTest() {
  const view = { label: 'a bed' };
  const garden = buildTestGarden(view);

  const host = await startTestHost({ features: [garden] });

  return {
    view,
    capability: host.capability(['garden.plant']),
    readBeds: () =>
      host.read(garden, (tx) => tx.db.selectFrom('garden_beds').select(['name']).execute()),
  };
}

test('it plants a bed that its projection keeps', async () => {
  const ctx = await setupTest();

  await ctx.capability.act('garden.plant', { name: 'herbs' });

  const beds = await ctx.readBeds();

  expect(beds).toStrictEqual([{ name: 'herbs' }]);
});
