import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { createTempDir } from '@zgeoff/testing/fs';
import { run } from '@zgeoff/testing/process';

test('it bundles the nixie command, its SQLite worker and its sandbox programs, with no test-only source', async () => {
  const folder = createTempDir('nixie-bundle');

  const result = await run([process.execPath, join(import.meta.dir, 'run-release-build.ts')], {
    args: [join(folder.path, 'out')],
  });

  expect(result).toStrictEqual({
    exitCode: 0,
    stdout:
      'the release bundle holds main.js, model-guest.js, page-guest.js, script-check.js, script-guest.js, sqlite-worker.js, with no test-only source\n',
    stderr: '',
  });
});

test.each([
  {
    name: 'nixie command',
    file: 'main.js',
    message: 'a lookup that compares no input came back diverged',
  },
  {
    name: 'model guest',
    file: 'model-guest.js',
    message: 'the provider package sent a Messages request that is not JSON',
  },
])('it keeps the message of each failed invariant in the $name', async (row) => {
  const folder = createTempDir('nixie-bundle');
  const outdir = join(folder.path, 'out');

  await run([process.execPath, join(import.meta.dir, 'run-release-build.ts')], { args: [outdir] });

  const text = await Bun.file(join(outdir, row.file)).text();

  // tiny-invariant throws the bare prefix when isProduction is true, even with the message bundled
  expect({
    throwsMessages: text.includes('var isProduction = false;\nvar prefix = "Invariant failed";'),
    holdsMessage: text.includes(`"${row.message}"`),
  }).toStrictEqual({ throwsMessages: true, holdsMessage: true });
});

test('it refuses to release a command that reaches the entry of the test build', async () => {
  const folder = createTempDir('nixie-bundle');
  const entry = join(import.meta.dir, '..', 'test-utils', 'recover', 'run-fault-nixie.ts');

  const result = await run([process.execPath, join(import.meta.dir, 'run-release-build.ts')], {
    args: [join(folder.path, 'out'), entry],
  });

  expect(result).toStrictEqual({
    exitCode: 1,
    stdout: '',
    stderr: expect.stringMatching(
      /^the release bundle holds test-only sources: .*test-utils\/recover\/run-fault-nixie\.ts/u,
    ),
  });
});
