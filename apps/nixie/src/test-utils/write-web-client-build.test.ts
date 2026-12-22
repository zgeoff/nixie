import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { updateEnv } from '@zgeoff/testing';
import { writeWebClientBuild } from './write-web-client-build.ts';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-web-build-'));

  onTestFinished(() => rm(folder, { recursive: true, force: true }));

  // a folder of the test's own, so another process's build in the shared one never counts here
  updateEnv('TMPDIR', folder);

  return { folder };
}

test("it writes one build into each caller's folder, and leaves no build folder behind", async () => {
  const ctx = await setupTest();

  const [first, second] = await Promise.all([
    writeWebClientBuild(join(ctx.folder, 'first')),
    writeWebClientBuild(join(ctx.folder, 'second')),
  ]);

  const firstPage = await Bun.file(join(first, 'index.html')).text();
  const secondPage = await Bun.file(join(second, 'index.html')).text();
  const names = await readdir(ctx.folder);

  expect(firstPage).toInclude('<html');
  expect(secondPage).toBe(firstPage);
  expect(names.filter((name) => name.startsWith('web-client-build-'))).toStrictEqual([]);
});
