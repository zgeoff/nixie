import { expect, test } from 'bun:test';
import { startScreensHost } from '../test-utils/start-screens-host.ts';

function setupTest() {
  return startScreensHost();
}

test('it lists the saved layouts of one screen alone, while that screen is offline', async () => {
  const ctx = await setupTest();
  const desk = await ctx.openTab('ses-desk');
  const hall = await ctx.openTab('ses-hall');
  const tides = await ctx.addWidget();

  await ctx.hall.run('screens.switch', { isOn: true });
  await ctx.fillScreen(desk.screenID, tides.instanceID);
  await ctx.fillScreen(hall.screenID, tides.instanceID);
  await ctx.conversation.run('screens.save-layout', { screenID: desk.screenID, name: 'Morning' });
  await ctx.conversation.run('screens.save-layout', { screenID: hall.screenID, name: 'Dinner' });

  desk.close();

  await ctx.runWorker('screens.disconnect');

  ctx.advance(61_000);

  await ctx.runWorker('screens.disconnect');

  const listed = await ctx.conversation.run('screens.list-layouts', { screenID: desk.screenID });

  expect(listed).toStrictEqual([
    { layoutID: expect.any(String), name: 'Morning', savedAt: expect.any(Number) },
  ]);
});

test('it refuses a screen that is not there', async () => {
  const ctx = await setupTest();
  const result = await ctx.conversation.act('screens.list-layouts', { screenID: 'scn_gone' });

  expect(result).toMatchObject({ kind: 'refused', refusal: { kind: 'no-screen' } });
});
