import { expect, test } from 'bun:test';
import { z } from 'zod';
import { startScreensHost } from '../test-utils/start-screens-host.ts';

function setupTest() {
  return startScreensHost();
}

test('it draws a widget that nobody published, with the inputs to try', async () => {
  const ctx = await setupTest();

  const widgetID = await ctx.addDraft({
    manifest: { inputs: { type: 'object', properties: { port: { type: 'string' } } } },
  });

  const drawn = await ctx.conversation.act('screens.preview-widget', {
    widgetID,
    inputs: { port: 'North' },
    width: 800,
  });

  const [sent] = ctx.renderer.sent;

  expect(drawn).toMatchObject({
    kind: 'done',
    value: { picture: expect.any(String), width: 800, height: 720, pixelRatio: 1, errors: [] },
  });

  expect(sent?.pickText('/rpc/pages/screens/widget/index.html')).toContain('North');
});

test('it draws an instance with its own inputs', async () => {
  const ctx = await setupTest();

  const widget = await ctx.addWidget({
    manifest: { inputs: { type: 'object', properties: { port: { type: 'string' } } } },
    inputs: { port: 'South' },
  });

  await ctx.conversation.run('screens.preview-widget', { instanceID: widget.instanceID });

  expect(ctx.renderer.sent[0]?.pickText('/rpc/pages/screens/widget/index.html')).toContain('South');
});

test('it lists what is wrong with the page beside its picture', async () => {
  const ctx = await setupTest();
  const widget = await ctx.addWidget();

  await ctx.conversation.run('screens.edit-widget', {
    widgetID: widget.widgetID,
    revision: 1,
    changes: [{ put: { path: 'index.html', text: '<script src="gone.js"></script>' } }],
  });

  const drawn = await ctx.conversation.act('screens.preview-widget', {
    widgetID: widget.widgetID,
  });

  expect(drawn).toMatchObject({
    kind: 'done',
    value: {
      picture: expect.any(String),
      errors: [
        { region: null, atMs: Date.UTC(2030, 0, 1), message: expect.stringContaining('gone.js') },
      ],
    },
  });
});

test('it forgets the drawing of a widget with the original of a picture in it', async () => {
  const ctx = await setupTest();
  const fileID = await ctx.paint();
  const widgetID = await ctx.addDraft({ manifest: { images: [fileID] } });
  const drawn = await ctx.conversation.run('screens.preview-widget', { widgetID });

  await ctx.forgetFile(fileID);

  const opened = await ctx.desk.act('files.open', {
    file: z.object({ picture: z.string() }).parse(drawn).picture,
  });

  expect(opened).toMatchObject({ kind: 'refused', refusal: { kind: 'no-file' } });
});

test('it refuses inputs that the widget does not take', async () => {
  const ctx = await setupTest();

  const widget = await ctx.addWidget({
    manifest: { inputs: { type: 'object', properties: { port: { type: 'string' } } } },
    inputs: { port: 'South' },
  });

  const drawn = await ctx.conversation.act('screens.preview-widget', {
    widgetID: widget.widgetID,
    inputs: { port: 7 },
  });

  expect(drawn).toMatchObject({ kind: 'refused', refusal: { kind: 'inputs-do-not-fit' } });
});

test('it gives no picture in a nixie with no renderer, and says so', async () => {
  const ctx = await startScreensHost({ hasRenderer: false });
  const widget = await ctx.addWidget();

  const drawn = await ctx.conversation.act('screens.preview-widget', {
    widgetID: widget.widgetID,
  });

  expect(drawn).toMatchObject({
    kind: 'done',
    value: {
      picture: null,
      reason: 'This nixie has no renderer, so it can draw no picture.',
    },
  });
});
