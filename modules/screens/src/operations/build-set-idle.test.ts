import { expect, test } from 'bun:test';
import { startScreensHost } from '../test-utils/start-screens-host.ts';

function setupTest() {
  return startScreensHost();
}

test('it fills the screen with a picture when asked, and shows the whole picture when left out', async () => {
  const ctx = await setupTest();
  const desk = await ctx.openTab('ses-desk');
  const fileID = await ctx.paint();

  await ctx.conversation.run('screens.set-idle', {
    screenID: desk.screenID,
    blocks: [{ fileID, fit: 'fill' }, { fileID }],
  });

  const scene = await desk.waitForScene((one) => one.idle.length === 2);

  expect(scene.idle).toMatchObject([
    { kind: 'picture', fit: 'fill' },
    { kind: 'picture', fit: 'whole' },
  ]);
});
