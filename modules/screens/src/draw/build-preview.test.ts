import { expect, test } from 'bun:test';
import { DRAWN_FILE_POLICY, DRAWN_PAGE_POLICY } from '@heynixie/screen-page';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { startScreensHost } from '../test-utils/start-screens-host.ts';
import type { TestTab } from '../test-utils/start-screens-host.ts';

interface ShownWidget {
  readonly widgetID: string;
  readonly instanceID: string;
}

async function setupTest() {
  const ctx = await startScreensHost();

  return {
    ...ctx,

    // A browser of a tablet's size, over the whole of its window.
    reportSize: (tab: TestTab) => {
      tab.report({
        kind: 'size',
        width: 2000,
        height: 1200,
        pixelRatio: 2,
        theme: 'dark',
        zone: 'Australia/Sydney',
        isDrawn: true,
      });
    },

    // Takes the widget off the main region of a screen, and forgets it.
    forgetWidget: async (screenID: string, widget: ShownWidget) => {
      await ctx.conversation.run('screens.place', { screenID, region: 'main', instanceID: null });
      await ctx.conversation.run('screens.retire', { instanceID: widget.instanceID });
      await ctx.conversation.run('screens.retire', { widgetID: widget.widgetID });

      await ctx.desk.run('screens.forget-widget', {
        widgetID: widget.widgetID,
        name: 'Tides',
        instanceIDs: [widget.instanceID],
      });
    },
  };
}

test('it draws the pages that a screen shows, at the size of the screen', async () => {
  const ctx = await setupTest();
  const tab = await ctx.openTab('ses-desk');

  ctx.reportSize(tab);

  const widget = await ctx.addWidget({ html: '<p>High tide</p>' });

  await ctx.fillScreen(tab.screenID, widget.instanceID);

  const drawn = await ctx.conversation.act('screens.preview', { screenID: tab.screenID });

  const [sent] = ctx.renderer.sent;
  const page = sent?.drawing.scene.layout?.regions[0]?.page;

  invariant(page, 'the picture has the page');

  expect(drawn).toMatchObject({
    kind: 'done',
    value: {
      picture: expect.any(String),
      reason: null,
      width: 2000,
      height: 1200,
      pixelRatio: 2,
      errors: [],
    },
  });

  expect({
    request: sent?.request,
    theme: sent?.drawing.theme,
    html: sent?.pickText(`/rpc/pages/screens/${page.path}`),
  }).toMatchObject({
    request: { width: 2000, height: 1200, pixelRatio: 2, zone: 'Australia/Sydney' },
    theme: 'dark',
    html: expect.stringContaining('High tide'),
  });
});

test('it runs the program as a plain account, in a sandbox that is gone afterwards', async () => {
  const ctx = await setupTest();
  const tab = await ctx.openTab('ses-desk');

  ctx.reportSize(tab);

  await ctx.conversation.run('screens.preview', { screenID: tab.screenID });

  expect({
    command: ctx.renderer.commands.at(-1),
    limits: ctx.renderer.specs.at(-1)?.limits,
    held: ctx.renderer.held.size,
  }).toStrictEqual({
    command: [
      'setpriv',
      '--reuid=1000',
      '--regid=1000',
      '--clear-groups',
      '--',
      'bun',
      '/app/draw.js',
      'draw',
    ],
    limits: { vcpus: 1, memoryMiB: 1024, diskMiB: 4096 },
    held: 0,
  });
});

test('it says that an offline screen has no picture, and gives the errors of its pages', async () => {
  const ctx = await setupTest();
  const tab = await ctx.openTab('ses-desk');

  ctx.reportSize(tab);

  const widget = await ctx.addWidget();

  await ctx.fillScreen(tab.screenID, widget.instanceID);

  const scene = await tab.waitForScene(
    (one) => one.layout?.regions[0]?.page?.shownID !== undefined,
  );

  const shownID = scene.layout?.regions[0]?.page?.shownID;

  invariant(shownID !== undefined, 'the region shows a page');

  tab.report({ kind: 'error', shownID, revision: 1, message: 'tide is not defined' });
  tab.close();
  ctx.advance(60 * 60_000);

  const drawn = await ctx.conversation.act('screens.preview', { screenID: tab.screenID });

  expect(drawn).toMatchObject({
    kind: 'done',
    value: {
      picture: null,
      reason: 'The screen is offline. Try again once it is back.',
      errors: [{ region: 'main', message: 'tide is not defined' }],
    },
  });

  expect(ctx.renderer.sent).toBeArrayOfSize(0);
});

test('it gives what the pages reported while they were drawn, by their region', async () => {
  const ctx = await setupTest();
  const tab = await ctx.openTab('ses-desk');

  ctx.reportSize(tab);

  const widget = await ctx.addWidget();

  await ctx.fillScreen(tab.screenID, widget.instanceID);

  ctx.renderer.draw = () => {
    const page = ctx.renderer.sent[0]?.drawing.scene.layout?.regions[0]?.page;

    invariant(page, 'the picture has the page');

    return Promise.resolve({
      kind: 'drawn',
      errors: [{ shownID: page.shownID, message: 'chart is not defined' }],
    });
  };

  const drawn = await ctx.conversation.act('screens.preview', { screenID: tab.screenID });

  expect(drawn).toMatchObject({
    kind: 'done',
    value: { errors: [{ region: 'main', message: 'chart is not defined' }] },
  });
});

test('it gives an error once when the page that is open on the screen and its drawing both report it', async () => {
  const ctx = await setupTest();
  const tab = await ctx.openTab('ses-desk');

  ctx.reportSize(tab);

  const widget = await ctx.addWidget();

  await ctx.fillScreen(tab.screenID, widget.instanceID);

  const scene = await tab.waitForScene((one) => (one.layout?.regions[0]?.page ?? null) !== null);

  const page = scene.layout?.regions[0]?.page;

  invariant(page, 'the region shows a page');

  const shownID = page.shownID;

  tab.report({
    kind: 'views',
    views: [{ viewID: 'view-1', shownID, inputKey: page.inputKey, handlers: [] }],
  });

  tab.report({ kind: 'error', shownID, revision: 1, message: 'tide is not defined' });

  ctx.renderer.draw = () =>
    Promise.resolve({
      kind: 'drawn',
      errors: [{ shownID, message: 'Uncaught ReferenceError: tide is not defined' }],
    });

  const drawn = await ctx.conversation.act('screens.preview', { screenID: tab.screenID });

  expect(drawn).toMatchObject({
    kind: 'done',
    value: {
      picture: expect.any(String),
      errors: [{ region: 'main', message: 'tide is not defined' }],
    },
  });
});

test('it gives each error the time when its page reported it', async () => {
  const ctx = await setupTest();
  const tab = await ctx.openTab('ses-desk');

  ctx.reportSize(tab);

  const widget = await ctx.addWidget();

  await ctx.fillScreen(tab.screenID, widget.instanceID);

  const scene = await tab.waitForScene((one) => (one.layout?.regions[0]?.page ?? null) !== null);

  const shownID = scene.layout?.regions[0]?.page?.shownID;

  invariant(shownID !== undefined, 'the region shows a page');

  tab.report({ kind: 'error', shownID, revision: 1, message: 'tide is not defined' });
  ctx.advance(60_000);
  tab.report({ kind: 'error', shownID, revision: 1, message: 'moon is not defined' });
  ctx.advance(60_000);

  const drawn = await ctx.conversation.act('screens.preview', { screenID: tab.screenID });

  expect(drawn).toMatchObject({
    kind: 'done',
    value: {
      errors: [
        { region: 'main', atMs: Date.UTC(2030, 0, 1), message: 'tide is not defined' },
        { region: 'main', atMs: Date.UTC(2030, 0, 1) + 60_000, message: 'moon is not defined' },
      ],
    },
  });
});

test('it leaves out the errors from before the widget was published again', async () => {
  const ctx = await setupTest();
  const tab = await ctx.openTab('ses-desk');

  ctx.reportSize(tab);

  const widget = await ctx.addWidget();

  const widgetID = widget.widgetID;

  await ctx.fillScreen(tab.screenID, widget.instanceID);

  const scene = await tab.waitForScene((one) => (one.layout?.regions[0]?.page ?? null) !== null);

  const shownID = scene.layout?.regions[0]?.page?.shownID;

  invariant(shownID !== undefined, 'the region shows a page');

  tab.report({ kind: 'error', shownID, revision: 1, message: 'tide is not defined' });

  const put = { path: 'index.html', text: '<p>Ebb</p>' };

  await ctx.conversation.run('screens.edit-widget', { widgetID, revision: 1, changes: [{ put }] });
  await ctx.conversation.run('screens.publish-widget', { widgetID, revision: 2 });

  const drawn = await ctx.conversation.act('screens.preview', { screenID: tab.screenID });

  expect(drawn).toMatchObject({ kind: 'done', value: { errors: [] } });
});

test('it gives what the drawing found while the open page still runs the revision from before a publish', async () => {
  const ctx = await setupTest();
  const tab = await ctx.openTab('ses-desk');

  ctx.reportSize(tab);

  const widget = await ctx.addWidget();

  const widgetID = widget.widgetID;

  await ctx.fillScreen(tab.screenID, widget.instanceID);

  const scene = await tab.waitForScene((one) => (one.layout?.regions[0]?.page ?? null) !== null);

  const page = scene.layout?.regions[0]?.page;

  invariant(page, 'the region shows a page');

  const shownID = page.shownID;

  tab.report({
    kind: 'views',
    views: [{ viewID: 'view-1', shownID, inputKey: page.inputKey, handlers: [] }],
  });

  const put = { path: 'index.html', text: '<p>Ebb</p>' };

  await ctx.conversation.run('screens.edit-widget', { widgetID, revision: 1, changes: [{ put }] });
  await ctx.conversation.run('screens.publish-widget', { widgetID, revision: 2 });

  ctx.renderer.draw = () =>
    Promise.resolve({ kind: 'drawn', errors: [{ shownID, message: 'ebb is not defined' }] });

  const drawn = await ctx.conversation.act('screens.preview', { screenID: tab.screenID });

  expect(drawn).toMatchObject({
    kind: 'done',
    value: { errors: [{ region: 'main', message: 'ebb is not defined' }] },
  });
});

test('it keeps the newest 20 errors of a region when the drawing of a closed page adds one', async () => {
  const ctx = await setupTest();
  const tab = await ctx.openTab('ses-desk');

  ctx.reportSize(tab);

  const widget = await ctx.addWidget();

  await ctx.fillScreen(tab.screenID, widget.instanceID);

  const scene = await tab.waitForScene((one) => (one.layout?.regions[0]?.page ?? null) !== null);

  const shownID = scene.layout?.regions[0]?.page?.shownID;

  invariant(shownID !== undefined, 'the region shows a page');

  for (let count = 1; count <= 20; count += 1) {
    tab.report({ kind: 'error', shownID, revision: 1, message: `broken ${String(count)}` });
  }

  ctx.advance(60_000);

  ctx.renderer.draw = () =>
    Promise.resolve({ kind: 'drawn', errors: [{ shownID, message: 'broken in the drawing' }] });

  const drawn = await ctx.conversation.run('screens.preview', { screenID: tab.screenID });

  const message = z.object({ message: z.string() });
  const preview = z.object({ errors: z.array(message) }).parse(drawn);
  const messages = preview.errors.map((one) => one.message);

  expect([messages.length, messages.at(0), messages.at(-1)]).toStrictEqual([
    20,
    'broken 2',
    'broken in the drawing',
  ]);
});

test('it draws a covering text alone, without the pages under it', async () => {
  const ctx = await setupTest();
  const tab = await ctx.openTab('ses-desk');

  ctx.reportSize(tab);

  const widget = await ctx.addWidget();

  const screenID = tab.screenID;

  await ctx.fillScreen(screenID, widget.instanceID);
  await ctx.conversation.run('screens.show', { screenID, markdown: '# Dinner', minutes: 5 });
  await ctx.conversation.run('screens.preview', { screenID });

  const [sent] = ctx.renderer.sent;

  expect({
    layout: sent?.drawing.scene.layout,
    block: sent?.drawing.scene.show?.block,
    addresses: sent?.request.files.map((file) => file.address),
  }).toStrictEqual({
    layout: null,
    block: { kind: 'markdown', text: '# Dinner' },
    addresses: ['/index.html', '/drawing.js', '/drawing.css'],
  });
});

test('it lets the page of a widget alone do anything in a frame of the drawing', async () => {
  const ctx = await setupTest();
  const tab = await ctx.openTab('ses-desk');

  ctx.reportSize(tab);

  const widget = await ctx.addWidget();

  const widgetID = widget.widgetID;
  const put = { path: 'draw.js', text: 'let depth = 1;' };

  await ctx.conversation.run('screens.edit-widget', { widgetID, revision: 1, changes: [{ put }] });
  await ctx.conversation.run('screens.publish-widget', { widgetID, revision: 2 });
  await ctx.fillScreen(tab.screenID, widget.instanceID);
  await ctx.conversation.run('screens.preview', { screenID: tab.screenID });

  const files = ctx.renderer.sent[0]?.request.files ?? [];

  const policies = new Map(files.map((file) => [file.address.split('/').at(-1), file.policy]));

  expect([policies.get('index.html'), policies.get('draw.js')]).toStrictEqual([
    DRAWN_PAGE_POLICY,
    DRAWN_FILE_POLICY,
  ]);
});

test('it finishes the screen preview when a widget is forgotten during drawing', async () => {
  const ctx = await setupTest();
  const tab = await ctx.openTab('ses-desk');

  ctx.reportSize(tab);

  const widget = await ctx.addWidget();

  await ctx.fillScreen(tab.screenID, widget.instanceID);

  ctx.renderer.draw = async () => {
    await ctx.forgetWidget(tab.screenID, widget);

    return { kind: 'drawn', errors: [] };
  };

  const drawn = await ctx.conversation.act('screens.preview', { screenID: tab.screenID });

  expect(drawn).toMatchObject({ kind: 'done' });
});

test('it keeps a preview if the source of a picture goes during rendering', async () => {
  const ctx = await setupTest();
  const tab = await ctx.openTab('ses-desk');

  ctx.reportSize(tab);

  const pondID = await ctx.paint();

  await ctx.conversation.run('screens.show', { screenID: tab.screenID, fileID: pondID });

  ctx.renderer.draw = async () => {
    await ctx.forgetFile(pondID);

    return { kind: 'drawn', errors: [] };
  };

  const drawn = await ctx.conversation.act('screens.preview', { screenID: tab.screenID });

  expect(drawn.kind).toBe('done');
});

test.each([
  { owner: 'files', result: 'failed' },
  { owner: 'screens', result: 'refused' },
] as const)(
  'it waits for the $owner projection before forgetting private widget files',
  async (row) => {
    const ctx = await setupTest();
    const widget = await ctx.addWidget();

    const subject = { type: 'screens.widget', id: widget.widgetID };

    const preview = await ctx.writeOldPreview(subject);

    await ctx.restart();
    await ctx.conversation.run('screens.retire', { instanceID: widget.instanceID });
    await ctx.conversation.run('screens.retire', { widgetID: widget.widgetID });
    await ctx.markIncomplete(row.owner);

    const input = { widgetID: widget.widgetID, name: 'Tides', instanceIDs: [widget.instanceID] };

    const blocked = await ctx.desk.act('screens.forget-widget', input);
    const before = await ctx.read((tx) => tx.readSubjectState(subject));

    expect({ result: blocked.kind, before }).toStrictEqual({
      result: row.result,
      before: 'present',
    });

    await ctx.restart();

    const removed = await ctx.desk.act('screens.forget-widget', input);

    const after = await ctx.read(async (tx) => ({
      widget: await tx.readSubjectState(subject),
      preview: await tx.readSubjectState(preview),
    }));

    expect({ result: removed.kind, after }).toStrictEqual({
      result: 'done',
      after: { widget: 'erased', preview: 'present' },
    });
  },
);

test('it keeps an older screen preview when its first reference names a covering picture', async () => {
  const ctx = await setupTest();
  const picture = await ctx.paint();
  const preview = await ctx.writeOldPreview({ type: 'files.file', id: picture });

  await ctx.restart();
  await ctx.forgetFile(picture);
  await ctx.restart();

  const states = await ctx.read(async (tx) => ({
    picture: await tx.readSubjectState({ type: 'files.file', id: picture }),
    preview: await tx.readSubjectState(preview),
  }));

  expect(states).toStrictEqual({ picture: 'erased', preview: 'present' });
});

test('it keeps an older screen preview after rebuilding and forgetting its only widget', async () => {
  const ctx = await setupTest();
  const tab = await ctx.openTab('ses-desk');
  const widget = await ctx.addWidget();

  await ctx.fillScreen(tab.screenID, widget.instanceID);

  const preview = await ctx.writeOldPreview({ type: 'screens.widget', id: widget.widgetID });
  const drawn = await ctx.conversation.run('screens.preview-widget', { widgetID: widget.widgetID });

  const widgetPreview = z.object({ picture: z.string() }).parse(drawn).picture;

  await ctx.restart();

  const reopened = await ctx.openTab('ses-desk');

  const project = await ctx.read((tx) =>
    tx.db
      .selectFrom('screens_widget_files')
      .select('file_id')
      .where('widget_id', '=', widget.widgetID)
      .executeTakeFirstOrThrow(),
  );

  await ctx.forgetWidget(reopened.screenID, widget);
  await ctx.restart();

  const states = await ctx.read(async (tx) => ({
    screen: await tx.readSubjectState(preview),
    widget: await tx.readSubjectState({ type: 'files.file', id: widgetPreview }),
    project: await tx.readSubjectState({ type: 'files.file', id: project.file_id }),
  }));

  expect(states).toStrictEqual({ screen: 'present', widget: 'erased', project: 'erased' });
});

test('it keeps a screen preview after forgetting the widget it shows', async () => {
  const ctx = await setupTest();
  const tab = await ctx.openTab('ses-desk');

  ctx.reportSize(tab);

  const widget = await ctx.addWidget();

  await ctx.fillScreen(tab.screenID, widget.instanceID);

  const fileID = await ctx.previewScreen(tab.screenID);

  await ctx.forgetWidget(tab.screenID, widget);

  const opened = await ctx.desk.act('files.open', { file: fileID });

  expect(opened).toMatchObject({ kind: 'done' });
});

test('it keeps the screen preview after forgetting a widget image’s original', async () => {
  const ctx = await setupTest();
  const tab = await ctx.openTab('ses-desk');

  ctx.reportSize(tab);

  const pondID = await ctx.paint();
  const widget = await ctx.addWidget({ manifest: { images: [pondID] } });

  await ctx.fillScreen(tab.screenID, widget.instanceID);

  const fileID = await ctx.previewScreen(tab.screenID);

  await ctx.forgetFile(pondID);

  const opened = await ctx.desk.act('files.open', { file: fileID });

  expect(opened).toMatchObject({ kind: 'done' });
});

test('it keeps the screen preview after forgetting the original of a covering picture', async () => {
  const ctx = await setupTest();
  const tab = await ctx.openTab('ses-desk');

  ctx.reportSize(tab);

  const pondID = await ctx.paint();

  await ctx.conversation.run('screens.show', { screenID: tab.screenID, fileID: pondID });

  const fileID = await ctx.previewScreen(tab.screenID);

  await ctx.forgetFile(pondID);

  const opened = await ctx.desk.act('files.open', { file: fileID });

  expect(opened).toMatchObject({ kind: 'done' });
});

test('it gives up on a renderer that never answers', async () => {
  const ctx = await setupTest();
  const tab = await ctx.openTab('ses-desk');

  ctx.reportSize(tab);

  ctx.renderer.draw = (signal) =>
    new Promise((_resolve, reject) => {
      signal?.addEventListener('abort', () => {
        reject(new Error('stopped'));
      });
    });

  const drawing = ctx.conversation.act('screens.preview', { screenID: tab.screenID });

  await waitFor(() => {
    invariant(ctx.renderer.sent.length === 1, 'it draws');
  });

  ctx.advance(60_000);

  const drawn = await drawing;

  expect(drawn).toMatchObject({
    kind: 'done',
    value: { picture: null, reason: 'The renderer did not finish. Try the preview again.' },
  });
});

test('it takes no bytes that are no picture', async () => {
  const ctx = await setupTest();
  const tab = await ctx.openTab('ses-desk');

  ctx.reportSize(tab);

  ctx.renderer.picture = new TextEncoder().encode('<script>');

  const drawn = await ctx.conversation.act('screens.preview', { screenID: tab.screenID });

  expect(drawn).toMatchObject({
    kind: 'done',
    value: { picture: null, reason: 'The renderer gave no picture. Try the preview again.' },
  });
});

test('it marks a saved preview as a photo when a visible widget shows one', async () => {
  const ctx = await setupTest();
  const tab = await ctx.openTab('ses-desk');

  ctx.reportSize(tab);

  const screenID = tab.screenID;

  const pondID = await ctx.paint();
  const widget = await ctx.addWidget({ manifest: { images: [pondID] } });

  await ctx.fillScreen(screenID, widget.instanceID);

  const drawn = await ctx.conversation.act('screens.preview', { screenID, save: true });

  expect({ drawn, saved: ctx.library.saved }).toMatchObject({
    drawn: {
      kind: 'done',
      value: { picture: expect.stringContaining('staged-'), imageID: 'image-1', reason: null },
    },
    saved: [
      {
        hasPhoto: true,
      },
    ],
  });
});

test('it saves a preview even after the original is forgotten', async () => {
  const ctx = await setupTest();
  const tab = await ctx.openTab('ses-desk');

  ctx.reportSize(tab);

  const screenID = tab.screenID;

  const pondID = await ctx.paint();
  const widget = await ctx.addWidget({ manifest: { images: [pondID] } });

  await ctx.fillScreen(screenID, widget.instanceID);
  await ctx.forgetFile(pondID);
  await ctx.conversation.run('screens.preview', { screenID, save: true });

  expect(ctx.library.saved).toHaveLength(1);
});

test('it leaves a photo that a page covers out of a saved preview', async () => {
  const ctx = await setupTest();
  const tab = await ctx.openTab('ses-desk');

  ctx.reportSize(tab);

  const screenID = tab.screenID;

  const pondID = await ctx.paint();
  const widget = await ctx.addWidget();

  await ctx.conversation.run('screens.set-idle', { screenID, blocks: [{ fileID: pondID }] });
  await ctx.fillScreen(screenID, widget.instanceID);
  await ctx.conversation.run('screens.preview', { screenID, save: true });

  expect(ctx.library.saved).toStrictEqual([{ hasPhoto: false }]);
});

test('it keeps the photo mark of a copied file whose text is changed', async () => {
  const ctx = await setupTest();
  const tab = await ctx.openTab('ses-desk');

  ctx.reportSize(tab);

  const screenID = tab.screenID;

  const widget = await ctx.addWidget();

  const widgetID = widget.widgetID;
  const path = 'pond.svg';

  const read = await ctx.conversation.act('screens.read-widget', { widgetID, path: 'index.html' });

  invariant(read.kind === 'done', 'the page has a text');

  const fileID = read.sources?.find((source) => source.type === 'files.file')?.id;

  await ctx.conversation.run('screens.edit-widget', {
    widgetID,
    revision: 1,
    changes: [{ put: { path, fileID } }],
  });

  // Whoever changes the text can't open the original.
  ctx.library.areAllPhotos = false;

  await ctx.conversation.run('screens.edit-widget', {
    widgetID,
    revision: 2,
    changes: [{ replace: { path, find: 'Tides', replace: 'Ebb' } }],
  });

  await ctx.conversation.run('screens.publish-widget', { widgetID, revision: 3 });
  await ctx.fillScreen(screenID, widget.instanceID);
  await ctx.conversation.run('screens.preview', { screenID, save: true });

  expect(ctx.library.saved.map((picture) => picture.hasPhoto)).toStrictEqual([true]);
});

test.each([
  [true, true],
  [false, false],
])(
  'it marks a saved preview by the mark kept with the picture that it shows, when that is %p',
  async (isPhoto, hasPhoto) => {
    const ctx = await setupTest();
    const tab = await ctx.openTab('ses-desk');

    ctx.reportSize(tab);

    ctx.library.areAllPhotos = isPhoto;

    const screenID = tab.screenID;

    const pondID = await ctx.paint();

    await ctx.conversation.run('screens.show', { screenID, fileID: pondID });

    // The mark was taken as the screen took its copy.
    ctx.library.areAllPhotos = !isPhoto;

    await ctx.conversation.run('screens.preview', { screenID, save: true });

    expect(ctx.library.saved.map((picture) => picture.hasPhoto)).toStrictEqual([hasPhoto]);
  },
);

test('it leaves the photo mark off a saved preview when the photo is only in an older revision', async () => {
  const ctx = await setupTest();
  const tab = await ctx.openTab('ses-desk');

  ctx.reportSize(tab);

  const screenID = tab.screenID;

  const pondID = await ctx.paint();
  const widget = await ctx.addWidget({ manifest: { images: [pondID] } });

  const widgetID = widget.widgetID;
  const changes = [{ manifest: { images: [] } }];

  await ctx.conversation.run('screens.edit-widget', { widgetID, revision: 1, changes });
  await ctx.conversation.run('screens.publish-widget', { widgetID, revision: 2 });
  await ctx.fillScreen(screenID, widget.instanceID);
  await ctx.conversation.run('screens.preview', { screenID, save: true });

  expect(ctx.library.saved.map((picture) => picture.hasPhoto)).toStrictEqual([false]);
});

test('it saves nothing in the images library unless it is asked to', async () => {
  const ctx = await setupTest();
  const tab = await ctx.openTab('ses-desk');

  ctx.reportSize(tab);

  const drawn = await ctx.conversation.act('screens.preview', { screenID: tab.screenID });

  expect({ drawn, saved: ctx.library.saved }).toMatchObject({
    drawn: { kind: 'done', value: { imageID: null } },
    saved: [],
  });
});

test('it refuses to save a preview in a nixie without images', async () => {
  const ctx = await startScreensHost({ hasImages: false });
  const tab = await ctx.openTab('ses-desk');

  const drawn = await ctx.conversation.act('screens.preview', {
    screenID: tab.screenID,
    save: true,
  });

  expect(drawn).toMatchObject({ kind: 'refused', refusal: { kind: 'images-off' } });
});
