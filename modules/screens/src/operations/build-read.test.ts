import { expect, test } from 'bun:test';
import { startScreensHost } from '../test-utils/start-screens-host.ts';

async function setupTest() {
  const host = await startScreensHost();
  const desk = await host.openTab('ses-desk');

  return { ...host, deskTab: desk };
}

test('it reads the instance in a region, and null for a blank one, on a screen that is off', async () => {
  const ctx = await setupTest();
  const tides = await ctx.addWidget();

  const screenID = ctx.deskTab.screenID;

  await ctx.conversation.run('screens.set-layout', {
    screenID,
    columns: ['1fr', '1fr'],
    rows: ['1fr'],
    regions: [
      { region: 'main', column: 1, row: 1 },
      { region: 'side', column: 2, row: 1 },
    ],
  });

  await ctx.conversation.run('screens.place', {
    screenID,
    region: 'main',
    instanceID: tides.instanceID,
  });

  await ctx.desk.run('screens.switch', { isOn: false });

  expect([
    await ctx.conversation.run('screens.read', { screenID, region: 'main' }),
    await ctx.conversation.run('screens.read', { screenID, region: 'side' }),
  ]).toStrictEqual([{ instanceID: tides.instanceID }, { instanceID: null }]);
});

test('it refuses a region that the layout does not have, and names the ones it has', async () => {
  const ctx = await setupTest();
  const tides = await ctx.addWidget();

  await ctx.fillScreen(ctx.deskTab.screenID, tides.instanceID);

  const result = await ctx.conversation.act('screens.read', {
    screenID: ctx.deskTab.screenID,
    region: 'top',
  });

  expect(result).toMatchObject({
    kind: 'refused',
    refusal: { kind: 'no-region', regions: ['main'] },
  });
});
