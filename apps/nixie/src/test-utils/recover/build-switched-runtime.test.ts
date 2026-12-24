import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startProcessSandboxes } from '../start-process-sandboxes.ts';
import { buildSwitchedRuntime } from './build-switched-runtime.ts';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'switched-runtime-'));

  onTestFinished(() => rm(folder, { recursive: true, force: true }));

  const offPath = join(folder, 'sandbox-host-off');
  const runtime = buildSwitchedRuntime(startProcessSandboxes(folder), offPath);

  return { offPath, ping: () => runtime.ping(new AbortController().signal) };
}

test('it answers a ping while no file lies at the path', async () => {
  const ctx = await setupTest();

  await expect(ctx.ping()).resolves.toBeUndefined();
});

test('it refuses a ping while a file lies at the path', async () => {
  const ctx = await setupTest();

  await writeFile(ctx.offPath, '');

  await expect(ctx.ping()).rejects.toThrow('the sandbox host does not answer');
});

test('it answers a ping again once the file is gone', async () => {
  const ctx = await setupTest();

  await writeFile(ctx.offPath, '');
  await rm(ctx.offPath);

  await expect(ctx.ping()).resolves.toBeUndefined();
});
