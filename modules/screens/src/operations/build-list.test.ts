import { expect, test } from 'bun:test';
import { startScreensHost } from '../test-utils/start-screens-host.ts';

function setupTest() {
  return startScreensHost({ startMs: Date.UTC(2030, 0, 1) });
}

test('it gives the time that the last tab closed as the time a screen went offline', async () => {
  const ctx = await setupTest();
  const tab = await ctx.openTab('ses-desk');

  ctx.advance(5000);
  tab.close();
  ctx.advance(61_000);

  const screens = await ctx.conversation.run('screens.list');

  expect(screens).toMatchObject([{ isOnline: false, offlineSince: Date.UTC(2030, 0, 1, 0, 0, 5) }]);
});

test('it gives no such time for a screen whose tab closed under 60 seconds ago', async () => {
  const ctx = await setupTest();
  const tab = await ctx.openTab('ses-desk');

  tab.close();
  ctx.advance(59_000);

  const screens = await ctx.conversation.run('screens.list');

  expect(screens).toMatchObject([{ isOnline: true, offlineSince: null }]);
});

test('it gives the picture that was shown, and not the copy that the screen draws', async () => {
  const ctx = await setupTest();
  const tab = await ctx.openTab('ses-desk');
  const fileID = await ctx.paint();

  await ctx.conversation.run('screens.show', { screenID: tab.screenID, fileID });

  const screens = await ctx.conversation.run('screens.list');

  expect(screens).toMatchObject([{ showing: { kind: 'show', fileID } }]);
});

test('it marks only the browser that carries the live call', async () => {
  const ctx = await setupTest();
  const desk = await ctx.openTab('ses-desk');
  const hall = await ctx.openTab('ses-hall');

  ctx.last.caller = 'ses-desk';

  const screens = await ctx.conversation.run('screens.list');

  expect(screens).toIncludeSameMembers([
    expect.objectContaining({ screenID: desk.screenID, isOnCall: true }),
    expect.objectContaining({ screenID: hall.screenID, isOnCall: false }),
  ]);
});
