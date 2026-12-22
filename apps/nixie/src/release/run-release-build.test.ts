import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { createTempDir } from '@zgeoff/testing/fs';
import { run } from '@zgeoff/testing/process';

test('it bundles the nixie command, its SQLite worker and the model guest, with no test-only source', async () => {
  const folder = createTempDir('nixie-bundle');

  const result = await run([process.execPath, join(import.meta.dir, 'run-release-build.ts')], {
    args: [join(folder.path, 'out')],
  });

  expect(result).toStrictEqual({
    exitCode: 0,
    stdout:
      'the release bundle holds main.js, model-guest.js, sqlite-worker.js, with no test-only source\n',
    stderr: '',
  });
});
