import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { updateEnv } from '@zgeoff/testing';
import type { PreviewBuildRun } from './read-device-preview-build';
import {
  readDevicePreviewBuild,
  readDevicePreviewBuildInputs,
  writeDevicePreviewBuild,
} from './read-device-preview-build';

test.each([
  'apps/server/src/release/read-device-preview-build.ts',
  'apps/server/src/start-preview-build.ts',
])('it rebuilds the preview when %s changes', (file) => {
  const matching = readDevicePreviewBuildInputs().filter((input) =>
    new Bun.Glob(input).match(file),
  );

  expect(matching).toStrictEqual([file]);
});

test('it starts the preview build through the launcher it is given, with the web app as its directory', async () => {
  const runs: PreviewBuildRun[] = [];

  await writeDevicePreviewBuild((run) => {
    runs.push(run);

    return Promise.resolve();
  }, '/tmp/preview-out');

  const web = join(import.meta.dir, '../../../web');

  expect(runs).toStrictEqual([
    {
      script: join(web, 'src/run-device-preview-build.ts'),
      directory: web,
      folder: '/tmp/preview-out',
    },
  ]);
});

test('it builds a missing preview through the launcher it is given, and keeps what the launcher wrote', async () => {
  const cache = await mkdtemp(join(tmpdir(), 'nixie-preview-cache-'));

  onTestFinished(() => rm(cache, { recursive: true, force: true }));

  // a cache of the test's own, so the template is missing and the launcher runs
  updateEnv('XDG_CACHE_HOME', cache);

  const runs: PreviewBuildRun[] = [];

  const preview = await readDevicePreviewBuild(async (run) => {
    runs.push(run);

    await Bun.write(join(run.folder, 'screen.js'), 'built by the stub');
  });

  const web = join(import.meta.dir, '../../../web');

  expect({ runs, files: await readdir(preview) }).toStrictEqual({
    runs: [
      {
        script: join(web, 'src/run-device-preview-build.ts'),
        directory: web,
        folder: expect.any(String),
      },
    ],
    files: ['screen.js'],
  });
});
