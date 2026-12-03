import { expect, onTestFinished, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStubBin, readStubCalls } from '@zgeoff/testing/bin';
import { $ } from 'bun';

// answers a view of the name with the name, and a view of the version with nothing, as npm does for a
// package whose version the registry lacks
function setupTest(
  npmScript = `#!/bin/sh\nif [ "$1" = view ] && [ "$3" = name ]; then echo "$2"; fi\nexit 0\n`,
) {
  const directory = mkdtempSync(join(tmpdir(), 'nixie-publish-npm-packages-'));

  onTestFinished(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  const tarballs = join(directory, 'tarballs');
  const summaryPath = join(directory, 'summary');
  const binPath = join(directory, 'bin');

  mkdirSync(tarballs);
  writeFileSync(summaryPath, '');
  writeFileSync(join(tarballs, 'example-one-1.2.3.tgz'), 'tarball one');
  createStubBin(binPath, 'npm', { script: npmScript });

  const sha256 = new Bun.CryptoHasher('sha256').update('tarball one').digest('hex');

  return {
    binPath,
    tarballs,
    summaryPath,
    run: (hash: string) =>
      $`${process.execPath} ${join(import.meta.dir, 'publish-npm-packages.ts')}`
        .env({
          PATH: `${binPath}:${process.env['PATH'] ?? ''}`,
          VERSION: '1.2.3',
          TARBALLS: tarballs,
          PACKED: JSON.stringify([
            { name: '@example/one', file: 'example-one-1.2.3.tgz', sha256: hash },
          ]),
          GITHUB_STEP_SUMMARY: summaryPath,
        })
        .nothrow()
        .quiet(),
    sha256,
  };
}

test('it publishes the tarball with provenance and runs no package script', async () => {
  const ctx = setupTest();

  const result = await ctx.run(ctx.sha256);

  expect(result.exitCode).toBe(0);

  expect(readStubCalls(ctx.binPath).map((call) => call.argv)).toStrictEqual([
    ['view', '@example/one', 'name'],
    ['view', '@example/one@1.2.3', 'version'],
    [
      'publish',
      join(ctx.tarballs, 'example-one-1.2.3.tgz'),
      '--provenance',
      '--access',
      'public',
      '--ignore-scripts',
    ],
  ]);
});

test('it publishes nothing when the tarball is not the one its pack job hashed', async () => {
  const ctx = setupTest();

  const result = await ctx.run('f'.repeat(64));

  expect(result.exitCode).toBe(1);
  expect(readStubCalls(ctx.binPath)).toStrictEqual([]);
});

test('it publishes nothing when npm holds the version already', async () => {
  const ctx = setupTest(`#!/bin/sh
if [ "$1" = view ] && [ "$3" = name ]; then echo "$2"; fi
if [ "$1" = view ] && [ "$3" = version ]; then echo 1.2.3; fi
exit 0
`);

  const result = await ctx.run(ctx.sha256);

  expect(result.exitCode).toBe(0);
  expect(readStubCalls(ctx.binPath).map((call) => call.argv[0])).toStrictEqual(['view', 'view']);
});

test('it warns and publishes nothing when npm holds no such package yet', async () => {
  const ctx = setupTest(`#!/bin/sh
echo "npm error code E404" >&2
exit 1
`);

  const result = await ctx.run(ctx.sha256);

  expect(result.exitCode).toBe(0);
  expect(result.stdout.toString()).toStartWith('::warning::npm holds no @example/one yet');
  expect(readStubCalls(ctx.binPath).map((call) => call.argv[0])).toStrictEqual(['view']);
});

test('it fails when npm cannot be reached', async () => {
  const ctx = setupTest(`#!/bin/sh
echo "npm error network" >&2
exit 1
`);

  const result = await ctx.run(ctx.sha256);

  expect(result.exitCode).toBe(1);
});
