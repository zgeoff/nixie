import { expect, onTestFinished, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStubBin } from '@zgeoff/testing/bin';
import { $ } from 'bun';

function setupTest() {
  const directory = mkdtempSync(join(tmpdir(), 'nixie-pack-npm-packages-'));

  onTestFinished(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  const outputPath = join(directory, 'output');
  const summaryPath = join(directory, 'summary');
  const tarballsPath = join(directory, 'tarballs');

  writeFileSync(outputPath, '');
  writeFileSync(join(directory, '.release-please-manifest.json'), JSON.stringify({ '.': '1.2.3' }));
  writeFileSync(summaryPath, '');

  for (const [folder, name] of [
    ['deploy/pulumi-k8s', '@example/kube'],
    ['libs/contract', '@example/contract'],
  ] as const) {
    mkdirSync(join(directory, folder), { recursive: true });
    writeFileSync(join(directory, folder, 'package.json'), JSON.stringify({ name }));
  }

  // writes the tarball that the real pack script leaves in the output folder
  const script = `#!/bin/sh
mkdir -p "$4"
printf 'tarball of %s' "$2" > "$4/$(basename "$2")-$3.tgz"
`;

  return {
    repoPath: directory,
    binPath: join(directory, 'bin'),
    outputPath,
    tarballsPath,
    summaryPath,
    script,
    scriptPath: join(import.meta.dir, 'pack-npm-packages.ts'),
  };
}

test('it packs both packages at the manifest version and gives each tarball with its sha256', async () => {
  const ctx = setupTest();

  createStubBin(ctx.binPath, 'bash', { script: ctx.script });

  const result = await $`${process.execPath} ${ctx.scriptPath}`
    .cwd(ctx.repoPath)
    .env({
      PATH: `${ctx.binPath}:${process.env['PATH'] ?? ''}`,
      TARBALLS: ctx.tarballsPath,
      GITHUB_OUTPUT: ctx.outputPath,
      GITHUB_STEP_SUMMARY: ctx.summaryPath,
    })
    .nothrow()
    .quiet();

  expect(result.exitCode).toBe(0);

  const written = readFileSync(ctx.outputPath, 'utf8');

  expect(JSON.parse(written.replace(/^packed=/u, ''))).toStrictEqual([
    {
      folder: 'deploy/pulumi-k8s',
      name: '@example/kube',
      version: '1.2.3',
      file: 'pulumi-k8s/pulumi-k8s-1.2.3.tgz',
      sha256: new Bun.CryptoHasher('sha256').update('tarball of deploy/pulumi-k8s').digest('hex'),
    },
    {
      folder: 'libs/contract',
      name: '@example/contract',
      version: '1.2.3',
      file: 'contract/contract-1.2.3.tgz',
      sha256: new Bun.CryptoHasher('sha256').update('tarball of libs/contract').digest('hex'),
    },
  ]);
});

test('it fails when the pack script leaves no tarball', async () => {
  const ctx = setupTest();

  createStubBin(ctx.binPath, 'bash');

  const result = await $`${process.execPath} ${ctx.scriptPath}`
    .cwd(ctx.repoPath)
    .env({
      PATH: `${ctx.binPath}:${process.env['PATH'] ?? ''}`,
      TARBALLS: ctx.tarballsPath,
      GITHUB_OUTPUT: ctx.outputPath,
      GITHUB_STEP_SUMMARY: ctx.summaryPath,
    })
    .nothrow()
    .quiet();

  expect(result.exitCode).not.toBe(0);
  expect(readFileSync(ctx.outputPath, 'utf8')).toBe('');
});
