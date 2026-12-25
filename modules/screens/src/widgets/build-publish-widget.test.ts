import { expect, test } from 'bun:test';
import { pickPage } from '../test-utils/pick-page.ts';
import { startScreensHost } from '../test-utils/start-screens-host.ts';

async function setupTest() {
  const host = await startScreensHost();

  const edit = (widgetID: string, revision: number, change: unknown) =>
    host.conversation.act('screens.edit-widget', { widgetID, revision, changes: [change] });

  const publish = (widgetID: string, revision: number) =>
    host.conversation.act('screens.publish-widget', { widgetID, revision });

  return { ...host, edit, publish };
}

test('it changes every screen that shows the widget, and only once it is published', async () => {
  const ctx = await setupTest();
  const tab = await ctx.openTab('ses-desk');
  const tides = await ctx.addWidget({ html: '<p>High tide</p>' });

  await ctx.fillScreen(tab.screenID, tides.instanceID);

  await ctx.edit(tides.widgetID, 1, {
    replace: { path: 'index.html', find: 'High', replace: 'Low' },
  });

  const draft = await tab.waitForScene((scene) => scene.layout?.regions[0]?.page !== null);
  const published = await ctx.publish(tides.widgetID, 2);
  const after = await tab.waitForScene((scene) => pickPage(scene).revision === 2);
  const page = await ctx.readFrame(pickPage(after).path);

  expect([pickPage(draft).revision, published, page?.body]).toMatchObject([
    1,
    {
      kind: 'done',
      value: { instanceIDs: [tides.instanceID], screenIDs: [tab.screenID] },
    },
    expect.stringContaining('<body><p>Low tide</p></body>'),
  ]);
});

test('it publishes nothing when the inputs of one instance no longer fit', async () => {
  const ctx = await setupTest();
  const tides = await ctx.addWidget({ inputs: { port: 'North' } });

  await ctx.edit(tides.widgetID, 1, {
    manifest: { inputs: { type: 'object', properties: { port: { type: 'integer' } } } },
  });

  const refused = await ctx.publish(tides.widgetID, 2);
  const listed = await ctx.conversation.run('screens.list-widgets');

  expect([refused, listed]).toMatchObject([
    {
      kind: 'refused',
      refusal: { kind: 'inputs-do-not-fit', instances: [{ name: 'Tides one' }] },
    },
    [{ revision: 2, publishedRevision: 1 }],
  ]);
});

test('it publishes nothing whose page names a file that the widget lacks', async () => {
  const ctx = await setupTest();
  const tides = await ctx.addWidget();

  await ctx.edit(tides.widgetID, 1, {
    put: { path: 'index.html', text: '<script src="absent.js"></script>' },
  });

  const result = await ctx.publish(tides.widgetID, 2);

  expect(result).toMatchObject({
    kind: 'refused',
    refusal: {
      kind: 'bad-widget',
      problems: ['index.html: the widget has no file absent.js'],
    },
  });
});

test.each([
  'https://tides.example/sk-secret-1',
  'https://tides.example/s%6b-secret-1',
  'https://tides.example/a?key=sk-secret-1',
])('it refuses to publish a widget that fetches %s, which holds a secret', async (url) => {
  const ctx = await setupTest();
  const tides = await ctx.addWidget();

  await ctx.edit(tides.widgetID, 1, { manifest: { sources: [{ url }] } });

  const result = await ctx.publish(tides.widgetID, 2);

  expect(result).toMatchObject({
    kind: 'refused',
    refusal: { kind: 'has-secret', site: 'https://tides.example' },
  });
});

test('it takes a page that names a declared picture by its address', async () => {
  const ctx = await setupTest();
  const tides = await ctx.addWidget();
  const fileID = await ctx.paint();

  await ctx.edit(tides.widgetID, 1, { manifest: { images: [fileID] } });

  await ctx.edit(tides.widgetID, 2, {
    put: { path: 'index.html', text: `<img src="pictures/${fileID}">` },
  });

  const result = await ctx.publish(tides.widgetID, 3);

  expect(result.kind).toBe('done');
});

test('it names a file that is gone since its original was forgotten', async () => {
  const ctx = await setupTest();
  const tides = await ctx.addWidget();
  const fileID = await ctx.paint();

  await ctx.edit(tides.widgetID, 1, { put: { path: 'pond.png', fileID } });
  await ctx.forgetFile(fileID);

  const result = await ctx.publish(tides.widgetID, 2);

  expect(result).toMatchObject({
    kind: 'refused',
    refusal: {
      kind: 'bad-widget',
      problems: ['The file pond.png is gone. Write it again, or remove it.'],
    },
  });
});

test('it names each site that the page fetches from as where the call reaches', async () => {
  const ctx = await setupTest();
  const tides = await ctx.addWidget();

  await ctx.edit(tides.widgetID, 1, {
    manifest: {
      sources: [
        { url: 'https://tides.example/a', refreshMinutes: 15 },
        { url: 'https://tides.example/b' },
        { url: 'https://moon.example/c' },
      ],
    },
  });

  await ctx.publish(tides.widgetID, 2);

  expect(ctx.judged.at(-1)).toStrictEqual({
    operation: 'screens.publish-widget',
    contacts: [
      { origin: 'https://tides.example', within: null },
      { origin: 'https://moon.example', within: null },
    ],
  });
});

test('it keeps each instance its own inputs, and tells an open page of a change', async () => {
  const ctx = await setupTest();
  const tab = await ctx.openTab('ses-desk');
  const tides = await ctx.addWidget({ inputs: { port: 'North', unit: null } });

  await ctx.fillScreen(tab.screenID, tides.instanceID);

  const first = await tab.waitForScene((scene) => scene.layout?.regions[0]?.page !== null);

  const before = pickPage(first);

  tab.report({
    kind: 'views',
    views: [
      {
        viewID: 'view-1',
        shownID: before.shownID,
        inputKey: before.inputKey,
        handlers: ['onInputsChanged'],
      },
    ],
  });

  const changed = await ctx.conversation.run('screens.set-inputs', {
    instanceID: tides.instanceID,
    merge: { port: 'South' },
  });

  const second = await tab.waitForScene((scene) => pickPage(scene).inputKey !== before.inputKey);

  const after = pickPage(second);

  expect({ changed, inputs: after.inputs, isSamePage: after.path === before.path }).toStrictEqual({
    changed: { mounted: 1, listening: 1 },
    inputs: { port: 'South', unit: null },
    isSamePage: true,
  });
});
