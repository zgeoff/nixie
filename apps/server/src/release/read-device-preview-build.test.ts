import { expect, test } from 'bun:test';
import { join } from 'node:path';
import type { PreviewBuildRun } from './read-device-preview-build';
import { readDevicePreviewBuildInputs, writeDevicePreviewBuild } from './read-device-preview-build';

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
