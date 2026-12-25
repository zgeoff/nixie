import { expect, test } from 'bun:test';
import type { ScenePage } from '@heynixie/screen-page';
import invariant from 'tiny-invariant';
import { pickPage } from '../test-utils/pick-page.ts';
import { startScreensHost } from '../test-utils/start-screens-host.ts';
import type { TestTab } from '../test-utils/start-screens-host.ts';

// A browser that shows one instance of a widget, whose port is North, in its region main.
async function setupTest() {
  const host = await startScreensHost();
  const tab = await host.openTab('ses-desk');
  const tides = await host.addWidget({ inputs: { port: 'North' } });

  await host.fillScreen(tab.screenID, tides.instanceID);

  const scene = await tab.waitForScene((one) => (one.layout?.regions[0]?.page ?? null) !== null);

  return {
    ...host,
    ...tides,
    tab,
    page: pickPage(scene),

    // One open page, as the browser reports it.
    reportView: (from: TestTab, page: Pick<ScenePage, 'inputKey' | 'shownID'>) => {
      from.report({
        kind: 'views',
        views: [
          {
            viewID: 'view-1',
            shownID: page.shownID,
            inputKey: page.inputKey,
            handlers: ['onData'],
          },
        ],
      });
    },
    publishNext: async () => {
      const widgetID = tides.widgetID;
      const put = { path: 'index.html', text: '<p>Ebb</p>' };
      const changes = [{ put }];

      await host.conversation.run('screens.edit-widget', { widgetID, revision: 1, changes });
      await host.conversation.run('screens.publish-widget', { widgetID, revision: 2 });
      await tab.waitForScene((one) => pickPage(one).revision === 2);
    },
    readInstance: () =>
      host.conversation.run('screens.read-widget', { instanceID: tides.instanceID }),
  };
}

test('it gives the revision and the inputs of an open page, where it is and when it reported', async () => {
  const ctx = await setupTest();

  ctx.advance(60_000);
  ctx.reportView(ctx.tab, ctx.page);

  const read = await ctx.readInstance();

  expect(read).toStrictEqual({
    kind: 'instance',
    name: 'Tides one',
    inputs: { port: 'North' },
    pages: [
      {
        screenID: ctx.tab.screenID,
        region: 'main',
        reportedAtMs: Date.UTC(2030, 0, 1) + 60_000,
        isCurrent: true,
        revision: 1,
        inputs: { port: 'North' },
        handlers: ['onData'],
      },
    ],
    errors: [],
  });
});

test('it keeps the inputs of an open page that has not taken newer ones', async () => {
  const ctx = await setupTest();

  ctx.reportView(ctx.tab, ctx.page);

  await ctx.conversation.run('screens.set-inputs', {
    instanceID: ctx.instanceID,
    merge: { port: 'South' },
  });

  await ctx.tab.waitForScene((scene) => pickPage(scene).inputKey !== ctx.page.inputKey);

  ctx.reportView(ctx.tab, ctx.page);

  const read = await ctx.readInstance();

  expect(read).toStrictEqual({
    kind: 'instance',
    name: 'Tides one',
    inputs: { port: 'South' },
    pages: [
      {
        screenID: ctx.tab.screenID,
        region: 'main',
        reportedAtMs: Date.UTC(2030, 0, 1),
        isCurrent: false,
        revision: 1,
        inputs: { port: 'North' },
        handlers: ['onData'],
      },
    ],
    errors: [],
  });
});

test('it keeps the revision of an open page that has not loaded a newer one', async () => {
  const ctx = await setupTest();

  ctx.reportView(ctx.tab, ctx.page);

  await ctx.publishNext();

  ctx.reportView(ctx.tab, ctx.page);

  const read = await ctx.readInstance();

  expect(read).toStrictEqual({
    kind: 'instance',
    name: 'Tides one',
    inputs: { port: 'North' },
    pages: [
      {
        screenID: ctx.tab.screenID,
        region: 'main',
        reportedAtMs: Date.UTC(2030, 0, 1),
        isCurrent: true,
        revision: 1,
        inputs: { port: 'North' },
        handlers: ['onData'],
      },
    ],
    errors: [],
  });
});

test('it lists a page that connects again with older inputs, and knows neither them nor its revision', async () => {
  const ctx = await setupTest();

  ctx.tab.close();

  await ctx.conversation.run('screens.set-inputs', {
    instanceID: ctx.instanceID,
    merge: { port: 'South' },
  });

  const again = await ctx.openTab('ses-desk');

  ctx.reportView(again, ctx.page);

  await again.waitForScene();

  const read = await ctx.readInstance();

  expect(read).toStrictEqual({
    kind: 'instance',
    name: 'Tides one',
    inputs: { port: 'South' },
    pages: [
      {
        screenID: ctx.tab.screenID,
        region: 'main',
        reportedAtMs: Date.UTC(2030, 0, 1),
        isCurrent: false,
        revision: null,
        inputs: null,
        handlers: ['onData'],
      },
    ],
    errors: [],
  });
});

test('it gives each error with the region of the page that reported it', async () => {
  const ctx = await setupTest();

  const screenID = ctx.tab.screenID;
  const instanceID = ctx.instanceID;

  await ctx.conversation.run('screens.set-layout', {
    screenID,
    columns: ['1fr', '1fr'],
    rows: ['1fr'],
    regions: [
      { region: 'main', column: 1, row: 1 },
      { region: 'side', column: 2, row: 1 },
    ],
  });

  await ctx.conversation.run('screens.place', { screenID, region: 'side', instanceID });

  const scene = await ctx.tab.waitForScene(
    (one) => (one.layout?.regions[1]?.page ?? null) !== null,
  );

  const shownID = scene.layout?.regions[1]?.page?.shownID;

  invariant(shownID !== undefined, 'the side shows a page');

  ctx.tab.report({ kind: 'error', shownID, message: 'tide is not defined' });

  const read = await ctx.readInstance();

  expect(read).toStrictEqual({
    kind: 'instance',
    name: 'Tides one',
    inputs: { port: 'North' },
    pages: [],
    errors: [
      {
        screenID,
        region: 'side',
        atMs: Date.UTC(2030, 0, 1),
        message: 'tide is not defined',
      },
    ],
  });
});

test('it drops the errors of a page once its widget is published again', async () => {
  const ctx = await setupTest();

  const shownID = ctx.page.shownID;

  ctx.tab.report({ kind: 'error', shownID, message: 'tide is not defined' });

  await ctx.publishNext();

  const read = await ctx.readInstance();

  expect(read).toMatchObject({ errors: [] });
});

test('it leaves out an error of a page that still runs the revision from before a publish', async () => {
  const ctx = await setupTest();

  const shownID = ctx.page.shownID;

  ctx.reportView(ctx.tab, ctx.page);

  await ctx.publishNext();

  ctx.tab.report({ kind: 'error', shownID, message: 'tide is not defined' });

  const read = await ctx.readInstance();

  expect(read).toMatchObject({ errors: [] });
});

test('it gives an error of a page that loaded the newly published revision', async () => {
  const ctx = await setupTest();

  const shownID = ctx.page.shownID;

  ctx.reportView(ctx.tab, ctx.page);

  await ctx.publishNext();

  // The browser takes the old page away, and the new one fails before it says what it handles.
  ctx.tab.report({ kind: 'views', views: [] });
  ctx.tab.report({ kind: 'error', shownID, message: 'ebb is not defined' });

  const read = await ctx.readInstance();

  expect(read).toMatchObject({ errors: [{ region: 'main', message: 'ebb is not defined' }] });
});
