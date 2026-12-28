import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startScreensHost } from '../test-utils/start-screens-host.ts';
import type { ScreensHostOptions } from '../test-utils/start-screens-host.ts';

async function setupTest(options: ScreensHostOptions = {}) {
  const host = await startScreensHost(options);
  const tides = await host.addWidget({ html: '<p>High tide</p>' });

  const widgetID = tides.widgetID;

  const edit = (revision: number, ...changes: readonly unknown[]) =>
    host.conversation.act('screens.edit-widget', { widgetID, revision, changes });

  const readText = (path: string, revision?: number) =>
    host.conversation.act('screens.read-widget', {
      widgetID,
      path,
      ...(revision === undefined ? {} : { revision }),
    });

  return { ...host, ...tides, edit, readText };
}

test('it applies every change of an edit in order, or none of them', async () => {
  const ctx = await setupTest();

  const edited = await ctx.edit(
    1,
    { put: { path: 'draw.js', text: 'let depth = 1;' } },
    { replace: { path: 'draw.js', find: '1', replace: '2' } },
    { move: { path: 'draw.js', to: 'js/draw.js' } },
  );

  const refused = await ctx.edit(
    2,
    { remove: { path: 'js/draw.js' } },
    { replace: { path: 'index.html', find: 'absent', replace: '' } },
  );

  expect([edited, refused, await ctx.readText('js/draw.js')]).toMatchObject([
    { kind: 'done', value: { revision: 2 } },
    { kind: 'refused', refusal: { kind: 'no-match', path: 'index.html' } },
    { kind: 'done', value: { revision: 2, text: 'let depth = 2;' } },
  ]);
});

test('it refuses an edit made from an older revision, and names the newest', async () => {
  const ctx = await setupTest();

  await ctx.edit(1, { put: { path: 'draw.js', text: 'one' } });

  const result = await ctx.edit(1, { put: { path: 'draw.js', text: 'two' } });

  expect(result).toMatchObject({ kind: 'refused', refusal: { kind: 'stale', revision: 2 } });
});

test('it answers an edit that changes nothing with the revision that is there', async () => {
  const ctx = await setupTest();
  const edited = await ctx.edit(1, { put: { path: 'index.html', text: '<p>High tide</p>' } });

  const history = await ctx.conversation.run('screens.read-widget', {
    widgetID: ctx.widgetID,
    history: true,
  });

  expect([edited, history]).toMatchObject([
    { kind: 'done', value: { revision: 1 } },
    { revisions: [{ revision: 1 }] },
  ]);
});

test('it keeps each older revision as it was, and brings one back with a write', async () => {
  const ctx = await setupTest();

  await ctx.edit(1, { put: { path: 'index.html', text: '<p>Low tide</p>' } });

  const old = await ctx.readText('index.html', 1);

  const restored = await ctx.conversation.act('screens.write-widget', {
    widgetID: ctx.widgetID,
    revision: 2,
    from: 1,
  });

  expect([old, restored, await ctx.readText('index.html')]).toMatchObject([
    { value: { text: '<p>High tide</p>' } },
    { kind: 'done', value: { revision: 3 } },
    { value: { revision: 3, text: '<p>High tide</p>' } },
  ]);
});

test('it takes no new room for a file that changes back to what it was', async () => {
  const ctx = await setupTest({ limits: { projectBytes: 40, totalBytes: 1000 } });

  await ctx.edit(1, { put: { path: 'index.html', text: '<p>Low tide</p>' } });

  const back = await ctx.edit(2, { put: { path: 'index.html', text: '<p>High tide</p>' } });
  const fresh = await ctx.edit(3, { put: { path: 'index.html', text: '<p>Slack water</p>' } });

  expect([back, fresh]).toMatchObject([
    { kind: 'done' },
    { kind: 'refused', refusal: { kind: 'too-large', limit: 'project' } },
  ]);
});

test('it holds every widget together to one limit', async () => {
  const ctx = await setupTest({ limits: { projectBytes: 1000, totalBytes: 40 } });

  const result = await ctx.conversation.act('screens.write-widget', {
    name: 'Moon',
    manifest: {},
    put: [{ path: 'index.html', text: '<p>A full moon over the harbour</p>' }],
  });

  expect(result).toMatchObject({
    kind: 'refused',
    refusal: { kind: 'too-large', limit: 'total' },
  });
});

test.each(['../draw.js', '/draw.js', 'art//tide.svg', 'art/./tide.svg', String.raw`a\b.js`, ''])(
  'it refuses a file at %j',
  async (path) => {
    const ctx = await setupTest();
    const result = await ctx.edit(1, { put: { path, text: 'draw()' } });

    expect(['refused', 'invalid']).toContain(result.kind);
  },
);

test('it refuses a move onto a file that is there', async () => {
  const ctx = await setupTest();

  const result = await ctx.edit(
    1,
    { put: { path: 'draw.js', text: 'draw()' } },
    { move: { path: 'draw.js', to: 'index.html' } },
  );

  expect(result).toMatchObject({
    kind: 'refused',
    refusal: { kind: 'path-taken', path: 'index.html' },
  });
});

test('it copies a file that you can open, and keeps the copy when you forget the original', async () => {
  const ctx = await setupTest();
  const fileID = await ctx.paint();
  const added = await ctx.edit(1, { put: { path: 'pond.png', fileID } });

  await ctx.forgetFile(fileID);

  const page = await ctx.readText('index.html');
  const picture = await ctx.readText('pond.png');

  expect([added, page, picture]).toMatchObject([
    { kind: 'done' },
    { kind: 'done', value: { text: '<p>High tide</p>' } },
    { kind: 'done', value: { kind: 'file' } },
  ]);
});

test('it checks a copied page for missing files just like a page written directly', async () => {
  const ctx = await setupTest();

  const added = await ctx.edit(1, {
    put: { path: 'index.html', text: '<script src="absent.js"></script>' },
  });

  const written = await ctx.readText('index.html');

  invariant(written.kind === 'done', 'the page has a text');

  const fileID = written.sources?.find((source) => source.type === 'files.file')?.id;

  const copied = await ctx.edit(2, { put: { path: 'index.html', fileID } });
  const payloads = await ctx.readKind('screens.widget-edited');

  expect([added, copied, payloads]).toMatchObject([
    { kind: 'done' },
    { kind: 'done' },
    [
      {
        kind: 'present',
        payload: {
          body: { needs: { problems: ['index.html: the widget has no file absent.js'] } },
        },
      },
      {
        kind: 'present',
        payload: {
          body: { needs: { problems: ['index.html: the widget has no file absent.js'] } },
        },
      },
    ],
  ]);
});

test('it reads the text of a copied file apart from what the assistant wrote, after a change of it too', async () => {
  const ctx = await setupTest();
  const written = await ctx.readText('index.html');

  invariant(written.kind === 'done', 'the page has a text');

  const fileID = written.sources?.find((source) => source.type === 'files.file')?.id;

  await ctx.edit(
    1,
    { put: { path: 'pond.txt', fileID } },
    { replace: { path: 'pond.txt', find: 'High', replace: 'Low' } },
  );

  expect([written, await ctx.readText('pond.txt')]).toMatchObject([
    { kind: 'done', value: { text: '<p>High tide</p>', copiedText: null } },
    { kind: 'done', value: { text: null, copiedText: '<p>Low tide</p>' } },
  ]);
});

test('it adds no revision for an edit that puts back the same files and pictures', async () => {
  const ctx = await setupTest();
  const fileID = await ctx.paint();

  const changes = [{ put: { path: 'pond.png', fileID } }, { manifest: { images: [fileID] } }];

  const first = await ctx.edit(1, ...changes);
  const second = await ctx.edit(2, ...changes);

  expect([first, second]).toMatchObject([
    { kind: 'done', value: { revision: 2 } },
    { kind: 'done', value: { revision: 2 } },
  ]);
});

test('it refuses a name that another widget has', async () => {
  const ctx = await setupTest();

  await ctx.addWidget({ name: 'Moon' });

  const result = await ctx.edit(1, { name: 'Moon' });

  expect(result).toMatchObject({ kind: 'refused', refusal: { kind: 'name-taken', name: 'Moon' } });
});

test('it reads the same after a restart', async () => {
  const ctx = await setupTest();

  await ctx.edit(1, { put: { path: 'index.html', text: '<p>Low tide</p>' } });

  const before = await ctx.conversation.run('screens.list-widgets');

  await ctx.restart();

  const after = await ctx.conversation.run('screens.list-widgets');
  const page = await ctx.readText('index.html');

  expect([after, page]).toMatchObject([before, { value: { text: '<p>Low tide</p>' } }]);
});

test('it keeps every instance version until the damaged instance is confirmed too', async () => {
  const ctx = await setupTest();

  const instanceID = ctx.instanceID;
  const widgetID = ctx.widgetID;

  await ctx.conversation.run('screens.set-inputs', { instanceID, name: 'South pier' });
  await ctx.conversation.run('screens.retire', { instanceID });
  await ctx.conversation.run('screens.retire', { widgetID });
  await ctx.seedDamagedInstance(instanceID);

  const refused = await ctx.desk.act('screens.forget-widget', {
    widgetID,
    name: 'Tides',
    instanceIDs: [],
  });

  const before = await ctx.readKind('screens.instance-changed');

  expect(refused).toMatchObject({ kind: 'refused', refusal: { kind: 'list-changed' } });
  expect(before.map((event) => event.kind)).toStrictEqual(['present', 'damaged']);

  await ctx.desk.run('screens.forget-widget', {
    widgetID,
    name: 'Tides',
    instanceIDs: [instanceID],
  });

  const after = await ctx.readKind('screens.instance-changed');

  expect(after.map((event) => event.kind)).toStrictEqual(['erased', 'erased']);
});

test('it waits for the instance list to rebuild even when the widget has no older previews', async () => {
  const ctx = await setupTest();

  const input = { widgetID: ctx.widgetID, name: 'Tides', instanceIDs: [ctx.instanceID] };

  await ctx.conversation.run('screens.retire', { instanceID: ctx.instanceID });
  await ctx.conversation.run('screens.retire', { widgetID: ctx.widgetID });
  await ctx.markIncomplete('screens');

  const refused = await ctx.desk.act('screens.forget-widget', input);
  const before = await ctx.readKind('screens.instance-changed');

  expect(refused).toMatchObject({ kind: 'refused', refusal: { kind: 'list-changed' } });
  expect(before.map((event) => event.kind)).toStrictEqual(['present']);

  await ctx.restart();
  await ctx.desk.run('screens.forget-widget', input);

  const after = await ctx.readKind('screens.instance-changed');

  expect(after.map((event) => event.kind)).toStrictEqual(['erased']);
});

test('it forgets a retired widget with every revision and file, and nothing else', async () => {
  const ctx = await setupTest();
  const moon = await ctx.addWidget({ name: 'Moon' });

  const instanceIDs = [ctx.instanceID];
  const seen = { widgetID: ctx.widgetID, name: 'Tides', instanceIDs };

  const early = await ctx.desk.act('screens.forget-widget', seen);

  await ctx.conversation.run('screens.retire', { instanceID: ctx.instanceID });
  await ctx.conversation.run('screens.retire', { widgetID: ctx.widgetID });

  const stale = await ctx.desk.act('screens.forget-widget', { ...seen, instanceIDs: [] });

  await ctx.desk.run('screens.forget-widget', seen);

  const left = await ctx.conversation.run('screens.list-widgets', { includeRetired: true });
  const revisions = await ctx.readKind('screens.widget-written');

  expect([early, stale, left, revisions.map((read) => read.kind)]).toMatchObject([
    { refusal: { kind: 'in-use' } },
    { refusal: { kind: 'list-changed' } },
    [{ name: 'Moon', widgetID: moon.widgetID }],
    ['erased', 'present'],
  ]);
});

test('it leaves the name of a widget you forget out of the receipt', async () => {
  const ctx = await setupTest();

  await ctx.conversation.run('screens.retire', { instanceID: ctx.instanceID });
  await ctx.conversation.run('screens.retire', { widgetID: ctx.widgetID });

  await ctx.desk.run('screens.forget-widget', {
    widgetID: ctx.widgetID,
    name: 'Tides',
    instanceIDs: [ctx.instanceID],
  });

  const sentences = await ctx.readReceipts('screens.forget-widget');

  expect(sentences).toStrictEqual(['Forget a widget, with every revision and instance']);
});

test('it names the widget while its forget waits for your answer', async () => {
  const ctx = await setupTest();

  await ctx.conversation.run('screens.retire', { instanceID: ctx.instanceID });
  await ctx.conversation.run('screens.retire', { widgetID: ctx.widgetID });

  ctx.rules.ruling = 'ask';
  ctx.rules.asksAbout = 'screens.forget-widget';

  await ctx.desk.act('screens.forget-widget', {
    widgetID: ctx.widgetID,
    name: 'Tides',
    instanceIDs: [ctx.instanceID],
  });

  const sentences = await ctx.readReceipts('screens.forget-widget');

  expect(sentences).toStrictEqual(['Forget the widget Tides, with every revision and instance']);
});

test('it keeps a text as plain text when the ending of its path gives no type', async () => {
  const ctx = await setupTest();

  await ctx.edit(
    1,
    { put: { path: 'notes', text: 'Low at six.' } },
    { put: { path: 'data.yaml', text: 'port: North' } },
    { put: { path: 'chart.css', text: 'p {}' } },
  );

  const read = await ctx.conversation.run('screens.read-widget', { widgetID: ctx.widgetID });

  expect(read).toMatchObject({
    files: [
      { path: 'chart.css', mediaType: 'text/css' },
      { path: 'data.yaml', mediaType: 'text/plain' },
      { path: 'index.html', mediaType: 'text/html' },
      { path: 'notes', mediaType: 'text/plain' },
    ],
  });
});
