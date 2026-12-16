import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startE2ENixie, startPreviewBuild, writeReleaseBundle } from '@heynixie/server/test-utils';

async function setupTest() {
  const directory = await mkdtemp(join(tmpdir(), 'nixie-release-loop-'));

  onTestFinished(() => rm(directory, { recursive: true, force: true }));

  return { outdir: join(directory, 'out') };
}

test('it loads a release bundle with the conversation and task roles on a loop profile, and goes on to add its images to the imp host', async () => {
  const ctx = await setupTest();

  await writeReleaseBundle(ctx.outdir, false, startPreviewBuild);

  const nixie = await startE2ENixie({
    release: join(ctx.outdir, 'main.js'),
    isDataEmpty: true,
  });

  const release = nixie.harness.start();

  const retry = await release.waitForLogEvent('start.retry');

  expect(retry).toMatchObject({ event: 'start.retry', step: 'add_images' });
});

test('it refuses to start a release bundle with a role on a loop profile and no loop image, and names the image', async () => {
  const ctx = await setupTest();

  await writeReleaseBundle(ctx.outdir, false, startPreviewBuild);

  const nixie = await startE2ENixie({
    release: join(ctx.outdir, 'main.js'),
    isDataEmpty: true,
  });

  const release = nixie.harness.startRelease(join(ctx.outdir, 'main.js'), [
    'fetch',
    'code',
    'computer',
    'render',
  ]);

  const exit = await release.exited;

  expect({ code: exit.code, output: release.readOutput() }).toMatchObject({
    code: 1,
    output: expect.stringContaining(
      'the profile scripted on the loop harness needs the loop image',
    ),
  });
});
