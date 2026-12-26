import { expect, test } from 'bun:test';
import { startScreensHost } from '../test-utils/start-screens-host.ts';

function setupTest() {
  return startScreensHost();
}

test('it starts the minutes of what waited for an offline screen once the screen is back', async () => {
  const ctx = await setupTest();
  const tab = await ctx.openTab('ses-desk');

  const screenID = tab.screenID;

  tab.close();
  ctx.advance(61_000);

  const shown = await ctx.conversation.run('screens.show', {
    screenID,
    markdown: '# Dinner',
    minutes: 2,
  });

  ctx.advance(10 * 60_000);

  const back = await ctx.openTab('ses-desk');
  const during = await back.waitForScene((scene) => scene.show !== null);

  ctx.advance(2 * 60_000);

  const after = await back.waitForScene((scene) => scene.show === null);

  expect([shown, during.show?.block, after.show]).toStrictEqual([
    { isWaiting: true },
    { kind: 'markdown', text: '# Dinner' },
    null,
  ]);
});
