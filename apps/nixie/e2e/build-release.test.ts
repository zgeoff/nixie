import { expect, test } from 'bun:test';
import { rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createTempDir } from '@zgeoff/testing/fs';
import { run, start } from '@zgeoff/testing/process';
import { writeReleaseBundle } from '../src/release/write-release-bundle.ts';
import { buildFaultEnv } from '../src/test-utils/recover/build-fault-env.ts';
import { writeInstalledStore } from '../src/test-utils/write-installed-store.ts';

async function setupTest() {
  const folder = createTempDir('build-release').path;
  const outdir = join(folder, 'out');
  const impdTokenPath = join(folder, 'impd.token');

  const store = await writeInstalledStore(folder);

  await writeReleaseBundle(outdir, join(import.meta.dir, '..', 'src', 'main.ts'));
  await writeFile(impdTokenPath, 'garden-impd-token');

  const guestPath = join(outdir, 'model-guest.js');

  // The bundled command outside the workspace, with sandbox settings for an impd that no one runs.
  const command = [process.execPath, join(outdir, 'main.js')];

  const options = {
    args: ['start'],
    cwd: folder,
    env: buildFaultEnv(process.env, {
      NIXIE_DATA_PATH: store.dataPath,
      NIXIE_ROOT_KEY_PATH: store.rootKeyPath,
      NIXIE_IMPD_URL: 'http://127.0.0.1:9',
      NIXIE_IMPD_TOKEN_PATH: impdTokenPath,
      NIXIE_MODEL_IMAGE: `guest@sha256:${'a'.repeat(64)}`,
    }),
  };

  return {
    guestPath,
    removeGuest: () => rm(guestPath),

    startWithSandbox: (env: Readonly<Record<string, string>> = {}) =>
      start(command, {
        ...options,
        env: (port) => ({ ...options.env, ...env, NIXIE_PORT: String(port) }),
      }),

    // One that wrongly starts never exits, and run stops it only at a time limit.
    runWithSandbox: () => run(command, { ...options, timeoutMs: 8000 }),
  };
}

// nixie reads the guest before it asks impd for a sandbox, so the line about impd shows that the
// bundle found its guest.
test('it reads the model guest beside the bundled command and waits for impd with the sandbox configured', async () => {
  const ctx = await setupTest();

  await using nixie = await ctx.startWithSandbox();

  const waiting = await nixie.waitForLine(/"event":"kernel\.worker_failed"/u);
  const exitCode = await nixie.stop();

  expect({ waiting, exitCode }).toStrictEqual({
    waiting: expect.stringContaining('"worker":"sandboxes.host"'),
    exitCode: 0,
  });
});

test('it refuses to start and names the model guest file when the bundle is missing it', async () => {
  const ctx = await setupTest();

  await ctx.removeGuest();

  const result = await ctx.runWithSandbox();

  expect(result).toStrictEqual({
    exitCode: 1,
    stdout: expect.stringMatching(
      /"event":"nixie\.start_refused","level":"error","reason":"model",.*"code":"ENOENT","path":"[^"]*model-guest\.js"/u,
    ),
    stderr: '',
  });
});

test('it warns that the fault build model setting is unknown and starts the release', async () => {
  const ctx = await setupTest();

  await using nixie = await ctx.startWithSandbox({ NIXIE_TEST_MODEL: 'not JSON' });

  await nixie.waitForLine(/"event":"nixie\.serving"/u);

  expect(nixie.output()).toMatch(/"event":"config\.unknown_key",[^\n]*"key":"NIXIE_TEST_MODEL"/u);
});
