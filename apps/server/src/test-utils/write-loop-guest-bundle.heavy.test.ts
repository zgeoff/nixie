import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writeLoopGuestBundle } from './write-loop-guest-bundle';

async function setupTest() {
  const directory = await mkdtemp(join(tmpdir(), 'nixie-loop-guest-bundle-'));

  onTestFinished(() => rm(directory, { recursive: true, force: true }));

  return { directory };
}

test("it writes the loop guest's bundle into the folder and names its entry file for nixie", async () => {
  const ctx = await setupTest();
  const env = await writeLoopGuestBundle(ctx.directory);

  expect({ env, files: await readdir(join(ctx.directory, 'loop-guest')) }).toStrictEqual({
    env: { NIXIE_TEST_LOOP_BUNDLE: join(ctx.directory, 'loop-guest', 'main.js') },
    files: ['main.js'],
  });
});
