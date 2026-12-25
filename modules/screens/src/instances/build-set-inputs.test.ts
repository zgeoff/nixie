import { expect, test } from 'bun:test';
import { pickPage } from '../test-utils/pick-page.ts';
import { startScreensHost } from '../test-utils/start-screens-host.ts';

test('it replaces a merged field whole, and leaves a page that handles no change loaded as it was', async () => {
  const ctx = await startScreensHost();
  const tab = await ctx.openTab('ses-desk');

  const tides = await ctx.addWidget({
    inputs: { harbour: { name: 'North', depth: 4 }, unit: 'm' },
  });

  await ctx.fillScreen(tab.screenID, tides.instanceID);

  const first = await tab.waitForScene(
    (scene) => (scene.layout?.regions[0]?.page ?? null) !== null,
  );

  const before = pickPage(first);

  await ctx.conversation.run('screens.set-inputs', {
    instanceID: tides.instanceID,
    merge: { harbour: { name: 'South' } },
  });

  const second = await tab.waitForScene((scene) => pickPage(scene).inputKey !== before.inputKey);

  const after = pickPage(second);

  expect({ inputs: after.inputs, isSamePage: after.path === before.path }).toStrictEqual({
    inputs: { harbour: { name: 'South' }, unit: 'm' },
    isSamePage: true,
  });
});
