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

test('it keeps the message of each failed invariant in the nixie command', async () => {
  const folder = createTempDir('nixie-bundle');
  const outdir = join(folder.path, 'out');

  await run([process.execPath, join(import.meta.dir, 'run-release-build.ts')], { args: [outdir] });

  const text = await Bun.file(join(outdir, 'main.js')).text();

  // tiny-invariant throws the bare prefix when isProduction is true, even with the message bundled
  expect({
    throwsMessages: text.includes('var isProduction = false;\nvar prefix = "Invariant failed";'),
    holdsMessage: text.includes('"an act with no key came back diverged"'),
  }).toStrictEqual({ throwsMessages: true, holdsMessage: true });
});
