import { expect, onTestFinished, test } from 'bun:test';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { install } from '@heynixie/core';
import { openLocalKeyRing } from '@heynixie/events';
import { openSqliteStore } from '@heynixie/store-sqlite';
import { systemClock } from '@zgeoff/std';
import { createTestTarget } from '../test-utils/create-test-target.ts';
import { createV1Source } from '../test-utils/create-v1-source.ts';
import { readInstallationState } from '../test-utils/read-installation-state.ts';
import { waitForStopped } from '../test-utils/wait-for-stopped.ts';
import { runImport } from './run-import.ts';

async function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'v1-import-kill-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const deploymentKeyText = Buffer.from(new Uint8Array(32).fill(7)).toString('base64');

  const files = await createV1Source(folder, { deploymentKeyText, withErasure: true });

  const targetDir = join(folder, 'v2');
  const targetKeyFile = join(folder, 'root.key');

  mkdirSync(targetDir);
  writeFileSync(targetKeyFile, new Uint8Array(32).fill(3), { mode: 0o600 });

  const childTmp = join(folder, 'tmp');

  mkdirSync(childTmp);

  const options = {
    sourceDir: files.sourceDir,
    keyFile: files.keyFile,
    fingerprintFile: files.fingerprintFile,
    targetPath: join(targetDir, 'nixie.db'),
    targetKeyFile,
  };

  // Starts the import in its own process and waits until it stops itself at the point.
  const startStopped = async (point: string) => {
    const child = Bun.spawn(
      [
        'bun',
        '--preload',
        join(import.meta.dir, '../test-utils/stop-points/preload.ts'),
        join(import.meta.dir, '../test-utils/run-import-child.ts'),
        JSON.stringify(options),
      ],
      {
        env: { ...process.env, V1_IMPORT_STOP_AT: point, TMPDIR: childTmp },
        stdout: 'pipe',
        stderr: 'pipe',
      },
    );

    onTestFinished(() => {
      child.kill('SIGKILL');
    });

    await waitForStopped(child.pid);

    return child;
  };

  const killAt = async (point: string) => {
    const child = await startStopped(point);

    child.kill('SIGKILL');

    await child.exited;
  };

  // A fresh install on the target, as `nixie install` would run it.
  const installFresh = () => {
    const opened = openSqliteStore(options.targetPath);

    if (opened.kind !== 'opened') {
      return opened.kind;
    }

    try {
      const installed = install(
        {
          store: opened.store,
          keyRing: openLocalKeyRing(new Uint8Array(32).fill(3)),
          features: [],
          clock: systemClock,
        },
        [{ role: 'owner' }],
      );

      return installed.kind === 'installed' ? 'installed' : installed.reason;
    } finally {
      opened.store.close();
    }
  };

  // The same child with the stop point named but no preload, as production runs it.
  const runUnwrapped = async (point: string) => {
    const child = Bun.spawn(
      ['bun', join(import.meta.dir, '../test-utils/run-import-child.ts'), JSON.stringify(options)],
      { env: { ...process.env, V1_IMPORT_STOP_AT: point }, stdout: 'pipe', stderr: 'pipe' },
    );

    onTestFinished(() => {
      child.kill('SIGKILL');
    });

    const output = await new Response(child.stdout).text();

    await child.exited;

    return output;
  };

  return { folder, childTmp, options, startStopped, killAt, installFresh, runUnwrapped };
}

test('it leaves, when killed after creating the target, a file that a rerun refuses before any write', async () => {
  const ctx = await setupTest();

  await ctx.killAt('created');

  const rerun = await runImport(ctx.options, [], createTestTarget());

  expect(existsSync(ctx.options.targetPath)).toBe(true);
  expect(readdirSync(ctx.childTmp)).toStrictEqual([]);
  expect(rerun).toMatchObject({ kind: 'refused', code: 'target-exists' });
  expect(statSync(ctx.options.targetPath).size).toBe(0);

  expect(rerun).toMatchObject({
    detail: expect.stringContaining('If the file is empty (0 bytes)'),
  });
});

test('it leaves, when killed before activation, only a staged store that a fresh install and a rerun refuse', async () => {
  const ctx = await setupTest();

  await ctx.killAt('staged');

  expect(readInstallationState(ctx.options.targetPath)).toBe('staged');
  expect(readdirSync(ctx.childTmp)).toStrictEqual([]);
  expect(ctx.installFresh()).toBe('already-installed');

  const rerun = await runImport(ctx.options, [], createTestTarget());

  expect(rerun).toMatchObject({ kind: 'refused', code: 'target-exists' });
  expect(readInstallationState(ctx.options.targetPath)).toBe('staged');
});

test('it leaves, when killed after activation, the complete active store, which a rerun leaves alone', async () => {
  const ctx = await setupTest();

  await ctx.killAt('activated');

  expect(readInstallationState(ctx.options.targetPath)).toBe('active');
  expect(readdirSync(ctx.childTmp)).toStrictEqual([]);

  const rerun = await runImport(ctx.options, [], createTestTarget());

  expect(rerun).toMatchObject({ kind: 'refused', code: 'target-exists' });
  expect(readInstallationState(ctx.options.targetPath)).toBe('active');
});

test('it ignores the stop point without the test preload, as production runs', async () => {
  const ctx = await setupTest();
  const output = await ctx.runUnwrapped('staged');

  expect(output).toContain('"kind":"imported"');
  expect(readInstallationState(ctx.options.targetPath)).toBe('active');
});

test('it lets only one of two imports from one source run, refusing the other source-running', async () => {
  const ctx = await setupTest();

  const outcomes = await Promise.all([
    runImport(ctx.options, [], createTestTarget()),
    runImport(
      { ...ctx.options, targetPath: `${ctx.options.targetPath}.second` },
      [],
      createTestTarget(),
    ),
  ]);

  expect(
    outcomes
      .map((outcome) => (outcome.kind === 'refused' ? outcome.code : outcome.kind))
      .toSorted(),
  ).toStrictEqual(['imported', 'source-running']);
});

test('it lets only one of two imports into one target finish, refusing the other target-exists', async () => {
  const ctx = await setupTest();

  const second = await createV1Source(mkdtempSync(join(ctx.folder, 'second-')), {
    deploymentKeyText: Buffer.from(new Uint8Array(32).fill(7)).toString('base64'),
    withErasure: true,
  });

  const outcomes = await Promise.all([
    runImport(ctx.options, [], createTestTarget()),
    runImport({ ...ctx.options, ...second }, [], createTestTarget()),
  ]);

  expect(
    outcomes
      .map((outcome) => (outcome.kind === 'refused' ? outcome.code : outcome.kind))
      .toSorted(),
  ).toStrictEqual(['imported', 'target-exists']);

  expect(readInstallationState(ctx.options.targetPath)).toBe('active');
});

test('it refuses a source that changes during the import before activation, and leaves no file behind', async () => {
  const ctx = await setupTest();
  const child = await ctx.startStopped('created');

  appendFileSync(join(ctx.options.sourceDir, 'keys.db'), 'SYNTHETIC-CHANGE');

  child.kill('SIGCONT');

  const output = await new Response(child.stdout).text();

  await child.exited;

  expect(output).toContain('"code":"fingerprint-mismatch"');
  expect(readdirSync(dirname(ctx.options.targetPath))).toStrictEqual([]);
  expect(readdirSync(ctx.childTmp)).toStrictEqual([]);
});
