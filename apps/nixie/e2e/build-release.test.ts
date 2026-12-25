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
  const modelKeyPath = join(folder, 'model.key');

  const store = await writeInstalledStore(folder);

  await writeReleaseBundle(outdir, join(import.meta.dir, '..', 'src', 'main.ts'));
  await writeFile(impdTokenPath, 'garden-impd-token');
  await writeFile(modelKeyPath, 'garden-model-key');

  const guestPath = join(outdir, 'model-guest.js');

  // The bundled command outside the workspace, with a model and an impd that no one runs.
  const command = [process.execPath, join(outdir, 'main.js')];

  const options = {
    args: ['start'],
    cwd: folder,
    env: buildFaultEnv(process.env, {
      NIXIE_DATA_PATH: store.dataPath,
      NIXIE_ROOT_KEY_PATH: store.rootKeyPath,
      NIXIE_MODEL_API: 'anthropic-messages',
      NIXIE_MODEL: 'garden-model-1',
      NIXIE_MODEL_BASE_URL: 'https://models.example.test',
      NIXIE_MODEL_EFFORT: 'medium',
      NIXIE_MODEL_KEY_PATH: modelKeyPath,
      NIXIE_MODEL_CONTEXT_WINDOW: '200000',
      NIXIE_IMPD_URL: 'http://127.0.0.1:9',
      NIXIE_IMPD_TOKEN_PATH: impdTokenPath,
      NIXIE_MODEL_IMAGE: `guest@sha256:${'a'.repeat(64)}`,
    }),
  };

  return {
    guestPath,
    removeGuest: () => rm(guestPath),

    startWithModel: () => start(command, options),

    // One that wrongly starts never exits, and run stops it only at a time limit.
    runWithModel: () => run(command, { ...options, timeoutMs: 8000 }),
  };
}

// nixie reads the guest before it asks impd for a sandbox, so the line about impd shows that the
// bundle found its guest.
test('it reads the model guest beside the bundled command, then starts and waits for impd, when it starts with a model', async () => {
  const ctx = await setupTest();
  const nixie = await ctx.startWithModel();
  const waiting = await nixie.waitForLine(/"event":"kernel\.worker_failed"/u);
  const exitCode = await nixie.stop();

  expect({ waiting, exitCode }).toStrictEqual({
    waiting: expect.stringContaining('"worker":"sandboxes.host"'),
    exitCode: 0,
  });
});

test('it refuses the model, naming the guest file, when the bundle has no guest beside the command', async () => {
  const ctx = await setupTest();

  await ctx.removeGuest();

  const result = await ctx.runWithModel();

  expect(result).toStrictEqual({
    exitCode: 1,
    stdout: expect.stringMatching(
      /"event":"nixie\.start_refused","level":"error","reason":"model",.*"code":"ENOENT","path":"[^"]*model-guest\.js"/u,
    ),
    stderr: '',
  });
});
