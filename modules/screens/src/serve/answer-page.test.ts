import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { pickPage } from '../test-utils/pick-page.ts';
import { startScreensHost } from '../test-utils/start-screens-host.ts';
import { widgetBody } from '../widgets/constants.ts';

async function setupTest() {
  const host = await startScreensHost();
  const tab = await host.openTab('ses-desk');

  // Shows a widget on the whole screen, and gives its page.
  const showWidget = async (widget: Parameters<typeof host.addWidget>[0]) => {
    const added = await host.addWidget(widget);

    await host.fillScreen(tab.screenID, added.instanceID);

    const scene = await tab.waitForScene(
      (one) => one.layout?.regions.some((region) => region.page !== null) === true,
    );

    return { ...added, page: pickPage(scene) };
  };

  return { ...host, tab, showWidget };
}

test('it serves the page of a widget with its inputs, under a policy of nixie alone', async () => {
  const ctx = await setupTest();
  const shown = await ctx.showWidget({ html: '<p>Tides</p>', inputs: { port: 'North' } });
  const answer = await ctx.readFrame(shown.page.path);

  expect(answer).toStrictEqual({
    body: expect.stringMatching(/"inputs":\{"port":"North"\}.*<body><p>Tides<\/p><\/body>/su),
    mediaType: 'text/html; charset=utf-8',
    policy: {
      scripts: ['https://nixie.example'],
      styles: ['https://nixie.example'],
      images: ['https://nixie.example', 'data:'],
      fonts: ['https://nixie.example', 'data:'],
    },
  });
});

test('it serves nothing for a ticket that nobody was given', async () => {
  const ctx = await setupTest();

  await ctx.showWidget({});

  const answer = await ctx.readFrame('guessed/index.html');

  expect(answer).toBeNull();
});

test('it serves nothing once something else is shown, or once the time of the page is over', async () => {
  const ctx = await setupTest();
  const shown = await ctx.showWidget({});

  await ctx.conversation.run('screens.place', {
    screenID: ctx.tab.screenID,
    region: 'main',
    instanceID: shown.instanceID,
    minutes: 5,
  });

  const scene = await ctx.tab.waitForScene((one) => pickPage(one).shownID !== shown.page.shownID);

  const timed = pickPage(scene);

  const during = await ctx.readFrame(timed.path);

  ctx.advance(5 * 60_000);

  expect({
    replaced: await ctx.readFrame(shown.page.path),
    during: during?.mediaType,
    after: await ctx.readFrame(timed.path),
  }).toStrictEqual({ replaced: null, during: 'text/html; charset=utf-8', after: null });
});

test.each([
  '../index.html',
  '%2e%2e/index.html',
  '%69ndex.html/../../secret',
  'absent.js',
  'packages/ink@1.2.3/ink.js',
  'pictures/00000000-0000-4000-8000-000000000001',
  '',
])('it serves nothing at %j under a real ticket', async (path) => {
  const ctx = await setupTest();
  const shown = await ctx.showWidget({});

  const ticket = shown.page.path.split('/')[0] ?? '';

  const answer = await ctx.readFrame(`${ticket}/${path}`);

  expect(answer).toBeNull();
});

test('it serves a declared picture by the ID that the page names, even after the original is forgotten', async () => {
  const ctx = await setupTest();
  const fileID = await ctx.paint();
  const shown = await ctx.showWidget({ manifest: { images: [fileID] } });

  const address = `${shown.page.path.split('/')[0] ?? ''}/pictures/${fileID}`;

  const before = await ctx.readFrame(address);

  await ctx.forgetFile(fileID);

  expect([before?.mediaType, await ctx.readFrame(address)]).toStrictEqual(['image/png', before]);
});

test('it keeps the widget address when the original picture is forgotten', async () => {
  const ctx = await setupTest();
  const fileID = await ctx.paint();
  const shown = await ctx.showWidget({ manifest: { images: [fileID] } });

  await ctx.forgetFile(fileID);

  ctx.tab.close();

  const again = await ctx.openTab('ses-desk');
  const scene = await again.waitForScene();

  expect(pickPage(scene).path).toBe(shown.page.path);
});

test('it reloads an open widget when its own picture is erased', async () => {
  const ctx = await setupTest();
  const fileID = await ctx.paint();
  const shown = await ctx.showWidget({ manifest: { images: [fileID] } });
  const [saved] = await ctx.readKind('screens.widget-written');

  invariant(saved?.kind === 'present', 'the widget has a saved revision');

  const [picture] = widgetBody.parse(saved.payload['body']).images;

  invariant(picture, 'the widget has a picture');

  await ctx.forgetFile(picture.fileID);

  const scene = await ctx.tab.waitForScene((one) => pickPage(one).path !== shown.page.path);

  const [address] = pickPage(scene).path.split('/');

  const answer = await ctx.readFrame(`${address}/pictures/${fileID}`);

  expect(answer).toBeNull();
});

test('it keeps the idle screen’s own picture after the original is forgotten', async () => {
  const ctx = await setupTest();
  const fileID = await ctx.paint();

  await ctx.conversation.run('screens.set-idle', {
    screenID: ctx.tab.screenID,
    blocks: [{ markdown: '# Home' }, { fileID }],
  });

  const before = await ctx.tab.waitForScene((scene) => scene.idle.length === 2);

  await ctx.forgetFile(fileID);

  const scene = await ctx.tab.waitForScene((one) => one.idle.length === 2);

  expect(scene.idle).toStrictEqual(before.idle);
});

test('it gives a browser that connects again the same address while the page stays', async () => {
  const ctx = await setupTest();
  const shown = await ctx.showWidget({});

  ctx.tab.close();

  const again = await ctx.openTab('ses-desk');
  const scene = await again.waitForScene();

  expect(pickPage(scene).path).toBe(shown.page.path);
});
