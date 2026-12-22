import { expect, test } from 'bun:test';
import { resolveProgram } from '@zgeoff/rig/e2e';
import { createTempDir } from '@zgeoff/testing/fs';
import { run, start } from '@zgeoff/testing/process';
import { buildFaultEnv } from '../src/test-utils/recover/build-fault-env.ts';
import { writeInstalledStore } from '../src/test-utils/write-installed-store.ts';

async function setupTest() {
  const folder = createTempDir('enforce-lock').path;

  const program = await resolveProgram('nixie');
  const store = await writeInstalledStore(folder);

  const settings = {
    NIXIE_DATA_PATH: store.dataPath,
    NIXIE_ROOT_KEY_PATH: store.rootKeyPath,
    TMPDIR: folder,
  };

  return {
    dataPath: store.dataPath,
    startNixie: () =>
      start(program.command, {
        args: ['start'],
        cwd: program.cwd,
        env: (port) => buildFaultEnv(process.env, { ...settings, NIXIE_PORT: String(port) }),
        ready: { stdout: /^serving /u },
      }),

    // Runs nixie start to its exit, so a second nixie that starts holds the test to the lane's limit.
    runSecondStart: () =>
      run(program.command, {
        args: ['start'],
        cwd: program.cwd,
        env: buildFaultEnv(process.env, settings),
        timeoutMs: 8000,
      }),
  };
}

test('it refuses a second nixie on the store of one that runs, and the first runs on', async () => {
  const ctx = await setupTest();

  await using first = await ctx.startNixie();

  const second = await ctx.runSecondStart();

  expect(second).toStrictEqual({
    exitCode: 1,
    stdout: expect.stringMatching(/^refused store-locked: [^\n]*\n$/u),
    stderr: '',
  });

  const exitCode = await first.stop();

  expect({ exitCode, output: first.output() }).toStrictEqual({
    exitCode: 0,
    output: expect.stringMatching(/\nstopped\n$/u),
  });
});
