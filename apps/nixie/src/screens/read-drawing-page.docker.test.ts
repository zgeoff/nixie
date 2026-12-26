import { expect, test } from 'bun:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setupTestRuntime } from '@heynixie/sandbox-docker/test-utils';
import { startScreensHost } from '@heynixie/screens/test-utils';
import { registerTestCleanup } from '@zgeoff/testing';
import { $ } from 'bun';
import invariant from 'tiny-invariant';
import { readDrawingPage } from './read-drawing-page.ts';

async function setupTest() {
  const image = process.env['NIXIE_RENDER_IMAGE'];

  invariant(image !== undefined, 'the test has the image that draws');

  const docker = await setupTestRuntime({ writablePaths: ['/work'] });
  const webDir = await mkdtemp(join(tmpdir(), 'drawing-page-'));

  registerTestCleanup(() => rm(webDir, { recursive: true, force: true }));

  const host = await startScreensHost({
    realRenderer: {
      runtime: docker.runtime,
      image,
      readPage: () => readDrawingPage((path) => readFile(path, 'utf8'), webDir),
    },
  });

  return { ...host, webDir };
}

// The images job of main.yml sets NIXIE_RENDER_IMAGE to the image it built; elsewhere, set it to a
// local build of guests/draw/Dockerfile to run this test.
test.skipIf(process.env['NIXIE_RENDER_IMAGE'] === undefined)(
  'it draws a preview in the image that ships, with the page of the web build',
  async () => {
    const ctx = await setupTest();

    // The page says how wide it is, then that it is drawn.
    const script = `
      pageErrors = [{ shownID: 'widget', message: String(innerWidth) }];
      isDrawn = true;
    `;

    await Bun.write(join(ctx.webDir, 'drawing/drawing.js'), script);
    await Bun.write(join(ctx.webDir, 'drawing/drawing.css'), '');

    const widgetID = await ctx.addDraft();
    const drawn = await ctx.conversation.act('screens.preview-widget', { widgetID, width: 640 });

    expect(drawn).toMatchObject({
      kind: 'done',
      value: {
        picture: expect.any(String),
        reason: null,
        width: 640,
        height: 720,
        errors: [{ region: 'widget', message: '640' }],
      },
    });
  },
);

test.skipIf(process.env['NIXIE_RENDER_IMAGE'] === undefined)(
  'it unpacks the tarball of a package in the image that ships',
  async () => {
    const ctx = await setupTest();

    await Bun.write(join(ctx.webDir, 'package/dist/ink.js'), 'var ink = 1;');
    await Bun.write(join(ctx.webDir, 'package/package.json'), '{}');

    const tarball = await $`tar -czf - -C ${ctx.webDir} package`.arrayBuffer();

    const sum = new Bun.CryptoHasher('sha512').update(tarball).digest('base64');

    ctx.outside.answers.set('https://registry.npmjs.org', () =>
      ctx.outside.requests.at(-1)?.endsWith('.tgz') === true
        ? new Response(tarball)
        : Response.json({
            name: 'ink',
            version: '1.0.0',
            _npmUser: { name: 'a-publisher' },
            dist: { integrity: `sha512-${sum}`, unpackedSize: 14 },
          }),
    );

    const added = await ctx.conversation.act('screens.add-package', {
      name: 'ink',
      version: '1.0.0',
    });

    expect(added).toMatchObject({
      kind: 'done',
      value: { bytes: 14, paths: ['dist/ink.js', 'package.json'], fileCount: 2 },
    });
  },
);
