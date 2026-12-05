import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createStubBin, readStubCalls } from '@zgeoff/testing/bin';
import { runHeadlessShellInstalls } from './run-headless-shell-installs';

async function setupTest() {
  const directory = await mkdtemp(join(tmpdir(), 'nixie-headless-shell-'));

  onTestFinished(() => rm(directory, { recursive: true, force: true }));

  return {
    binDir: join(directory, 'bin'),
    root: join(import.meta.dir, '..', '..'),
  };
}

test('it installs the headless shell through the playwright-core of the render guest and of the browser driver', async () => {
  const ctx = await setupTest();

  createStubBin(ctx.binDir, 'bun');

  const renderFolder = join(ctx.root, 'guests/render');
  const renderPackagePath = Bun.resolveSync('playwright-core/package.json', renderFolder);
  const driverFolder = dirname(Bun.resolveSync('@wringer/browser', join(ctx.root, 'verify')));
  const driverPackagePath = Bun.resolveSync('playwright-core/package.json', driverFolder);

  const cliPaths = new Set([
    join(dirname(renderPackagePath), 'cli.js'),
    join(dirname(driverPackagePath), 'cli.js'),
  ]);

  runHeadlessShellInstalls(ctx.root, { PATH: `${ctx.binDir}:/usr/bin:/bin` });

  expect(readStubCalls(ctx.binDir).map((call) => call.argv)).toStrictEqual(
    [...cliPaths].map((cliPath) => [cliPath, 'install', 'chromium-headless-shell']),
  );
});

test('it throws when an install fails', async () => {
  const ctx = await setupTest();

  createStubBin(ctx.binDir, 'bun', { answers: [] });

  expect(() => {
    runHeadlessShellInstalls(ctx.root, { PATH: `${ctx.binDir}:/usr/bin:/bin` });
  }).toThrowWithMessage(Error, /install chromium-headless-shell exited with 97/u);
});
