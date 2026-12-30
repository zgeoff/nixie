import { expect, onTestFinished, test } from 'bun:test';
import { readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { requestOperatorCode } from '@heynixie/local-server';
import { openLockHolder } from '@heynixie/store-sqlite/test-utils';
import { resolveProgram } from '@zgeoff/rig/e2e';
import { createTempDir } from '@zgeoff/testing/fs';
import { claimFreePorts, run, start } from '@zgeoff/testing/process';
import { buildFaultEnv } from '../src/test-utils/recover/build-fault-env.ts';
import { writeInstalledStore } from '../src/test-utils/write-installed-store.ts';

async function setupTest() {
  const folder = createTempDir('enforce-lock').path;
  const otherKeyPath = join(folder, 'other.key');

  await writeFile(otherKeyPath, crypto.getRandomValues(new Uint8Array(32)));

  const program = await resolveProgram('nixie');
  const store = await writeInstalledStore(folder);

  const settings = {
    NIXIE_DATA_PATH: store.dataPath,
    NIXIE_ROOT_KEY_PATH: store.rootKeyPath,
    TMPDIR: folder,
  };

  return {
    otherKeyPath,
    dataPath: store.dataPath,
    backupFolder: join(folder, 'saved'),
    listBackups: async () => {
      const names = await readdir(folder);

      return names.filter((name) => name.startsWith('saved'));
    },
    requestCode: () => requestOperatorCode(`${store.dataPath}.host.sock`, fetch),

    // Left to itself, the process kit picks a free port.
    startNixie: (port?: number) =>
      start(program.command, {
        args: ['start'],
        cwd: program.cwd,
        ...(port === undefined ? {} : { port }),
        env: (taken) => buildFaultEnv(process.env, { ...settings, NIXIE_PORT: String(taken) }),
        ready: { stdout: /"event":"nixie\.serving"/u },
      }),

    // A second nixie that wrongly starts never exits, and run stops it only at a time limit.
    runSecondStart: (env: Readonly<Record<string, string>> = {}) =>
      run(program.command, {
        args: ['start'],
        cwd: program.cwd,
        env: buildFaultEnv(process.env, { ...settings, ...env }),
        timeoutMs: 8000,
      }),

    runBackup: (to: string) =>
      run(program.command, {
        args: ['backup', '--to', to],
        cwd: program.cwd,
        env: buildFaultEnv(process.env, settings),
        timeoutMs: 8000,
      }),

    // Locks the store's own file the way a database tool can, without nixie's writer lock.
    lockStore: (locks: 'whole-store' | 'writes') => {
      onTestFinished(openLockHolder(store.dataPath, locks).close);
    },
  };
}

test('it refuses a second nixie on the store of one that runs, and the first runs on', async () => {
  const ctx = await setupTest();

  await using first = await ctx.startNixie();

  const second = await ctx.runSecondStart();

  expect(second).toStrictEqual({
    exitCode: 1,
    stdout: expect.stringMatching(
      /^\{[^\n]*"event":"nixie\.start_refused"[^\n]*"reason":"already-running"[^\n]*\n$/u,
    ),
    stderr: '',
  });

  const exitCode = await first.stop();

  expect({ exitCode, output: first.output() }).toStrictEqual({
    exitCode: 0,
    output: expect.stringMatching(/"event":"nixie\.stopped"\}\n$/u),
  });
});

test('it refuses a second nixie while the first is frozen, and the first goes on once it wakes', async () => {
  const ctx = await setupTest();

  await using first = await ctx.startNixie();

  process.kill(first.pid, 'SIGSTOP');

  const second = await ctx.runSecondStart();

  process.kill(first.pid, 'SIGCONT');

  const issued = await ctx.requestCode();

  expect({ second, issued }).toStrictEqual({
    second: {
      exitCode: 1,
      stdout: expect.stringMatching(
        /^\{[^\n]*"event":"nixie\.start_refused"[^\n]*"reason":"already-running"[^\n]*\n$/u,
      ),
      stderr: '',
    },
    issued: { kind: 'issued', code: expect.any(String), expiresAtMs: expect.any(Number) },
  });
});

test('it ends the process of a start that refuses, and the next start takes the same port', async () => {
  const ctx = await setupTest();

  const port = claimFreePorts(1).take();

  const refused = await ctx.runSecondStart({
    NIXIE_ROOT_KEY_PATH: ctx.otherKeyPath,
    NIXIE_PORT: String(port),
  });

  await using next = await ctx.startNixie(port);

  expect({ refused, port: next.port }).toStrictEqual({
    refused: {
      exitCode: 1,
      stdout: expect.stringMatching(
        /^\{[^\n]*"event":"nixie\.start_refused"[^\n]*"reason":"key"[^\n]*\n$/u,
      ),
      stderr: '',
    },
    port,
  });
});

test('it refuses a start as store-locked while another program locks the store', async () => {
  const ctx = await setupTest();

  ctx.lockStore('whole-store');

  const started = await ctx.runSecondStart({ NIXIE_PORT: String(claimFreePorts(1).take()) });

  expect(started).toStrictEqual({
    exitCode: 1,
    stdout: expect.stringMatching(
      /^\{[^\n]*"event":"nixie\.start_refused"[^\n]*"reason":"store-locked"[^\n]*by another program, such as a database tool; try again once it has ended"\}\n$/u,
    ),
    stderr: '',
  });
});

test('it refuses a backup while another program locks the whole store, says what may hold it and leaves no folder', async () => {
  const ctx = await setupTest();

  ctx.lockStore('whole-store');

  const backedUp = await ctx.runBackup(ctx.backupFolder);

  expect({ backedUp, left: await ctx.listBackups() }).toStrictEqual({
    backedUp: {
      exitCode: 1,
      stdout: `refused store-locked: ${ctx.dataPath} is locked by a nixie that did not answer at ${ctx.dataPath}.host.sock, by a restore, or by another program, such as a database tool; try again once it has ended\n`,
      stderr: '',
    },
    left: [],
  });
});

test('it backs up a stopped store while another program locks its writes', async () => {
  const ctx = await setupTest();

  ctx.lockStore('writes');

  const backedUp = await ctx.runBackup(ctx.backupFolder);

  expect({ backedUp, left: await ctx.listBackups() }).toStrictEqual({
    backedUp: {
      exitCode: 0,
      stdout: expect.stringMatching(
        /^backed up [^\n]* into [^\n]*saved; the copy took \d+ ms\nthe backup holds no root key[^\n]*\n$/u,
      ),
      stderr: '',
    },
    left: ['saved'],
  });
});
