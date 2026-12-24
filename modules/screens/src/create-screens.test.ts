import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startScreensHost } from './test-utils/start-screens-host.ts';

function setupTest() {
  return startScreensHost();
}

test('it makes the screen of a session once, over two tabs of one browser', async () => {
  const ctx = await setupTest();
  const first = await ctx.openTab('ses-hall');
  const second = await ctx.openTab('ses-hall');

  expect({
    isSame: first.screenID === second.screenID,
    listed: await ctx.conversation.run('screens.list'),
  }).toStrictEqual({
    isSame: true,
    listed: [
      {
        screenID: first.screenID,
        name: 'Hallway tablet',
        kind: 'screen',
        isSignedIn: true,
        sessionID: 'ses-hall',
        isOn: false,
        isOnline: true,
        offlineSince: null,
        sentLastMessage: false,
        size: null,
        showing: null,
        layout: null,
        savedLayouts: [],
      },
    ],
  });
});

test('it shows a text for its minutes, then what was there before', async () => {
  const ctx = await setupTest();
  const tab = await ctx.openTab('ses-desk');

  const screenID = tab.screenID;

  await ctx.conversation.run('screens.set-idle', { screenID, blocks: [{ markdown: '# Home' }] });
  await ctx.conversation.run('screens.show', { screenID, markdown: '# Dinner', minutes: 5 });

  const during = await tab.waitForScene((scene) => scene.show !== null);

  ctx.advance(5 * 60_000);

  const after = await tab.waitForScene((scene) => scene.show === null);

  expect([during.show?.block, after.idle]).toStrictEqual([
    { kind: 'markdown', text: '# Dinner' },
    [{ kind: 'markdown', text: '# Home' }],
  ]);
});

test('it refuses to show anything on a wall screen that nobody switched on', async () => {
  const ctx = await setupTest();
  const tab = await ctx.openTab('ses-hall');

  const screenID = tab.screenID;

  const shown = await ctx.conversation.act('screens.show', { screenID, markdown: 'Tea' });

  expect(shown).toMatchObject({
    kind: 'refused',
    refusal: { kind: 'screen-off' },
  });
});

test('it draws its own copy of a picture, behind a ticket that ends with the session', async () => {
  const ctx = await setupTest();
  const tab = await ctx.openTab('ses-desk');

  const screenID = tab.screenID;

  const fileID = await ctx.paint();

  await ctx.conversation.run('screens.show', { screenID, fileID, fit: 'fill' });

  const scene = await tab.waitForScene((one) => one.show !== null);

  const block = scene.show?.block;

  invariant(block?.kind === 'picture', 'the screen shows a picture');

  const open = await ctx.readFrame(block.path);

  ctx.sessions.set('ses-desk', { name: 'Desk browser', isLive: true, isOpen: false });

  expect([open?.mediaType, await ctx.readFrame(block.path)]).toStrictEqual(['image/png', null]);
});

test('it starts the minutes of a show for an offline screen once the screen is back', async () => {
  const ctx = await setupTest();
  const tab = await ctx.openTab('ses-desk');

  const screenID = tab.screenID;

  tab.close();

  await ctx.runWorker('screens.disconnect');

  ctx.advance(61_000);

  await ctx.runWorker('screens.disconnect');

  const shown = await ctx.conversation.run('screens.show', {
    screenID,
    markdown: 'Bins out',
    minutes: 2,
  });

  ctx.advance(10 * 60_000);

  const back = await ctx.openTab('ses-desk');
  const during = await back.waitForScene((scene) => scene.show !== null);

  ctx.advance(2 * 60_000);

  const after = await back.waitForScene((scene) => scene.show === null);

  expect([shown, during.show?.block, after.show]).toStrictEqual([
    { isWaiting: true },
    { kind: 'markdown', text: 'Bins out' },
    null,
  ]);
});

test('it takes away the screen of a session that was signed out, and keeps one that lapsed', async () => {
  const ctx = await setupTest();

  await ctx.openTab('ses-hall');

  const desk = await ctx.openTab('ses-desk');

  await ctx.endSession('ses-hall', 'signed-out');
  await ctx.endSession('ses-desk', 'lapsed');

  const listed = await ctx.conversation.run('screens.list');

  expect(listed).toMatchObject([{ screenID: desk.screenID, isSignedIn: false }]);
});

test('it removes a screen for you once its session has ended, and not before', async () => {
  const ctx = await setupTest();
  const tab = await ctx.openTab('ses-hall');

  const screenID = tab.screenID;

  const before = await ctx.desk.act('screens.remove', { screenID });

  await ctx.endSession('ses-hall', 'lapsed');
  await ctx.desk.run('screens.remove', { screenID });

  expect([before, await ctx.conversation.run('screens.list')]).toMatchObject([
    { kind: 'refused', refusal: { kind: 'signed-in' } },
    [],
  ]);
});
