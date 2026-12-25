import { expect, test } from 'bun:test';
import type { ScenePage } from '@heynixie/screen-page';
import { pickPage } from '../test-utils/pick-page.ts';
import { startScreensHost } from '../test-utils/start-screens-host.ts';
import type { TestTab } from '../test-utils/start-screens-host.ts';

// A browser that shows one instance of a widget, whose port is North.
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
    readInstance: () =>
      host.conversation.run('screens.read-widget', { instanceID: tides.instanceID }),
  };
}

test('it gives the revision and the inputs of an open page', async () => {
  const ctx = await setupTest();

  ctx.reportView(ctx.tab, ctx.page);

  const read = await ctx.readInstance();

  expect(read).toStrictEqual({
    kind: 'instance',
    name: 'Tides one',
    inputs: { port: 'North' },
    pages: [{ isCurrent: true, revision: 1, inputs: { port: 'North' }, handlers: ['onData'] }],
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
    pages: [{ isCurrent: false, revision: 1, inputs: { port: 'North' }, handlers: ['onData'] }],
    errors: [],
  });
});

test('it keeps the revision of an open page that has not loaded a newer one', async () => {
  const ctx = await setupTest();

  ctx.reportView(ctx.tab, ctx.page);

  const widgetID = ctx.widgetID;
  const put = { path: 'index.html', text: '<p>Ebb</p>' };

  await ctx.conversation.run('screens.edit-widget', { widgetID, revision: 1, changes: [{ put }] });
  await ctx.conversation.run('screens.publish-widget', { widgetID, revision: 2 });
  await ctx.tab.waitForScene((scene) => pickPage(scene).revision === 2);

  ctx.reportView(ctx.tab, ctx.page);

  const read = await ctx.readInstance();

  expect(read).toStrictEqual({
    kind: 'instance',
    name: 'Tides one',
    inputs: { port: 'North' },
    pages: [{ isCurrent: true, revision: 1, inputs: { port: 'North' }, handlers: ['onData'] }],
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
    pages: [{ isCurrent: false, revision: null, inputs: null, handlers: ['onData'] }],
    errors: [],
  });
});
