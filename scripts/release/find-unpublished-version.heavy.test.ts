import { expect, onTestFinished, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStubBin } from '@zgeoff/testing/bin';
import { $ } from 'bun';

function setupTest(npmScript: string) {
  const directory = mkdtempSync(join(tmpdir(), 'nixie-find-unpublished-version-'));

  onTestFinished(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  const outputPath = join(directory, 'output');
  const binPath = join(directory, 'bin');

  writeFileSync(outputPath, '');
  writeFileSync(join(directory, 'summary'), '');
  writeFileSync(join(directory, '.release-please-manifest.json'), '{".":"1.2.3"}');

  for (const [folder, name] of [
    ['deploy/pulumi-k8s', '@example/kube'],
    ['libs/contract', '@example/contract'],
  ] as const) {
    mkdirSync(join(directory, folder), { recursive: true });
    writeFileSync(join(directory, folder, 'package.json'), JSON.stringify({ name }));
  }

  createStubBin(binPath, 'npm', { script: npmScript });

  return {
    outputPath,
    run: () =>
      $`${process.execPath} ${join(import.meta.dir, 'find-unpublished-version.ts')}`
        .cwd(directory)
        .env({
          PATH: `${binPath}:${process.env['PATH'] ?? ''}`,
          GITHUB_OUTPUT: outputPath,
          GITHUB_STEP_SUMMARY: join(directory, 'summary'),
        })
        .nothrow()
        .quiet(),
  };
}

test('it needs a publish when a package that npm holds lacks the version', async () => {
  const ctx = setupTest(`#!/bin/sh\nif [ "$3" = name ]; then echo "$2"; exit 0; fi\nexit 0\n`);

  const result = await ctx.run();

  expect(result.exitCode).toBe(0);
  expect(readFileSync(ctx.outputPath, 'utf8')).toBe('version=1.2.3\nneeded=true\n');
});

test('it needs no publish when every package holds the version', async () => {
  const ctx = setupTest(`#!/bin/sh\nif [ "$3" = name ]; then echo "$2"; exit 0; fi\necho 1.2.3\n`);

  const result = await ctx.run();

  expect(result.exitCode).toBe(0);
  expect(readFileSync(ctx.outputPath, 'utf8')).toBe('version=1.2.3\nneeded=false\n');
});

test('it needs no publish when npm holds neither package yet', async () => {
  const ctx = setupTest(`#!/bin/sh\necho 'npm error code E404' >&2\nexit 1\n`);

  const result = await ctx.run();

  expect(result.exitCode).toBe(0);
  expect(readFileSync(ctx.outputPath, 'utf8')).toBe('version=1.2.3\nneeded=false\n');
});

test('it fails when npm fails for another reason', async () => {
  const ctx = setupTest(`#!/bin/sh\necho 'npm error code ECONNRESET' >&2\nexit 1\n`);

  const result = await ctx.run();

  expect(result.exitCode).not.toBe(0);
  expect(readFileSync(ctx.outputPath, 'utf8')).toBe('');
});
