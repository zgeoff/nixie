import { expect, onTestFinished, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStubBin, readStubCalls } from '@zgeoff/testing/bin';
import { $ } from 'bun';

function setupTest() {
  const directory = mkdtempSync(join(tmpdir(), 'nixie-tag-commit-'));

  onTestFinished(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  mkdirSync(join(directory, 'apps', 'server'), { recursive: true });

  writeFileSync(
    join(directory, 'apps', 'server', 'sandbox-manifest.json'),
    '{"conversation":"r/nixie-conversation@sha256:aa11","fetch":"r/nixie-fetch@sha256:bb22"}\n',
  );

  return {
    repoPath: directory,
    binPath: join(directory, 'bin'),
    scriptPath: join(import.meta.dir, 'tag-commit-images.ts'),
    env: {
      PATH: join(directory, 'bin'),
      SHA: 'c4a1',
      BACKUP: 'r/nixie-backup@sha256:ab12',
      WEB: 'r/nixie-web@sha256:cc33',
      NIXIE: 'r/nixie@sha256:dd44',
    },
  };
}

test('it stores each image under the commit tag, by its digest', async () => {
  const ctx = setupTest();

  createStubBin(ctx.binPath, 'docker');

  const result = await $`${process.execPath} ${ctx.scriptPath}`
    .cwd(ctx.repoPath)
    .env(ctx.env)
    .nothrow()
    .quiet();

  expect(result.exitCode).toBe(0);

  expect(readStubCalls(ctx.binPath).map((call) => call.argv.slice(-3))).toStrictEqual([
    ['--tag', 'r/nixie-conversation:sha-c4a1', 'r/nixie-conversation@sha256:aa11'],
    ['--tag', 'r/nixie-fetch:sha-c4a1', 'r/nixie-fetch@sha256:bb22'],
    ['--tag', 'r/nixie-backup:sha-c4a1', 'r/nixie-backup@sha256:ab12'],
    ['--tag', 'r/nixie-web:sha-c4a1', 'r/nixie-web@sha256:cc33'],
    ['--tag', 'r/nixie:sha-c4a1', 'r/nixie@sha256:dd44'],
  ]);
});

test('it stops at the first image that fails to tag', async () => {
  const ctx = setupTest();

  createStubBin(ctx.binPath, 'docker', {
    answers: [
      {
        args: [
          'buildx',
          'imagetools',
          'create',
          '--prefer-index=false',
          '--tag',
          'r/nixie-conversation:sha-c4a1',
          'r/nixie-conversation@sha256:aa11',
        ],
        exitCode: 1,
      },
    ],
  });

  const result = await $`${process.execPath} ${ctx.scriptPath}`
    .cwd(ctx.repoPath)
    .env(ctx.env)
    .nothrow()
    .quiet();

  expect(result.exitCode).not.toBe(0);
  expect(readStubCalls(ctx.binPath)).toHaveLength(1);
});
