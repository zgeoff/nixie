import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStubBin, readStubCalls } from '@zgeoff/testing/bin';
import { $ } from 'bun';

function setupTest() {
  const directory = mkdtempSync(join(tmpdir(), 'nixie-browser-image-'));

  onTestFinished(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  return {
    repoPath: directory,
    binPath: join(directory, 'bin'),
    scriptPath: join(import.meta.dir, 'check-browser-image.ts'),
  };
}

test.each([
  { image: 'computer', launch: '{"channel":"chromium","headless":true}' },
  { image: 'render', launch: '{"headless":true}' },
])('it starts the $image image browser with no network and passes', async (row) => {
  const ctx = setupTest();

  createStubBin(ctx.binPath, 'docker', { answers: [{ args: ['run'], stdout: '' }] });

  const result = await $`${process.execPath} ${ctx.scriptPath} ${row.image}`
    .cwd(ctx.repoPath)
    .env({ PATH: ctx.binPath, IMAGE: 'r/nixie-image@sha256:ee55' })
    .nothrow()
    .quiet();

  const [call] = readStubCalls(ctx.binPath);

  expect({
    exitCode: result.exitCode,
    argv: call?.argv.slice(0, 7),
    launches: call?.argv[8]?.includes(`chromium.launch(${row.launch})`),
  }).toStrictEqual({
    exitCode: 0,
    argv: ['run', '--rm', '--network', 'none', '--entrypoint', 'bun', 'r/nixie-image@sha256:ee55'],
    launches: true,
  });
});

test('it fails when the browser fails in the image', async () => {
  const ctx = setupTest();

  createStubBin(ctx.binPath, 'docker', {
    answers: [{ args: ['run'], exitCode: 1, stderr: 'no font draws' }],
  });

  const result = await $`${process.execPath} ${ctx.scriptPath} render`
    .cwd(ctx.repoPath)
    .env({ PATH: ctx.binPath, IMAGE: 'r/nixie-render@sha256:ee55' })
    .nothrow()
    .quiet();

  expect({ exitCode: result.exitCode, stdout: result.stdout.toString() }).toStrictEqual({
    exitCode: 1,
    stdout:
      "::error::the render image's browser fails to start or to draw CJK and Thai text: no font draws\n",
  });
});

test('it refuses a name that is no browser image', async () => {
  const ctx = setupTest();

  const result = await $`${process.execPath} ${ctx.scriptPath} fetch`
    .cwd(ctx.repoPath)
    .env({ PATH: ctx.binPath, IMAGE: 'r/nixie-fetch@sha256:ee55' })
    .nothrow()
    .quiet();

  expect(result.exitCode).toBe(2);
});
