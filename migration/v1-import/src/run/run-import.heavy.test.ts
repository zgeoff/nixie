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
import { openLocalKeyRing } from '@heynixie/events';
import { readInstallation, startHost } from '@heynixie/kernel';
import { createKernelTestTarget } from '../test-utils/create-kernel-test-target.ts';
import { createTestTarget } from '../test-utils/create-test-target.ts';
import { createV1Source } from '../test-utils/create-v1-source.ts';
import { openTargetStore } from '../test-utils/open-target-store.ts';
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
      ['bun', join(import.meta.dir, '../test-utils/run-import-child.ts'), JSON.stringify(options)],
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

  // Opens what a killed import left as nixie start would, reads its installation, and starts it in
  // the mode given, stopping a host that starts.
  const startLeft = async (mode: 'start' | 'install') => {
    const opened = await openTargetStore(options.targetPath);

    if (opened.kind !== 'opened') {
      throw new Error(`the store the import left did not open: ${opened.detail}`);
    }

    onTestFinished(async () => {
      await opened.store.close();
    });

    const installation = await readInstallation(opened.store);

    const plan = createKernelTestTarget().buildHostPlan(
      { ...opened.store, close: () => Promise.resolve() },
      openLocalKeyRing(new Uint8Array(32).fill(3)),
    );

    const started = await startHost(plan, { mode });

    if (started.kind === 'started') {
      await started.host.stop();
    }

    return { state: installation?.state ?? null, start: started.kind };
  };

  return { folder, childTmp, options, startStopped, killAt, startLeft };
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

test.each(['writing', 'converting', 'staged', 'activated'])(
  'it leaves, when killed at %s, a store that a rerun refuses and leaves alone',
  async (point) => {
    const ctx = await setupTest();

    await ctx.killAt(point);

    const sizeBytes = statSync(ctx.options.targetPath).size;

    const rerun = await runImport(ctx.options, [], createTestTarget());

    expect(readdirSync(ctx.childTmp)).toStrictEqual([]);
    expect(rerun).toMatchObject({ kind: 'refused', code: 'target-exists' });
    expect(statSync(ctx.options.targetPath).size).toBe(sizeBytes);
  },
);

test.each([
  ['writing', 'staged', 'refused'],
  ['converting', 'staged', 'refused'],
  ['staged', 'staged', 'refused'],
  ['activated', 'active', 'started'],
])(
  'it leaves, when killed at %s, an installation %s that a start then %s',
  async (point, state, start) => {
    const ctx = await setupTest();

    await ctx.killAt(point);

    const left: unknown = await ctx.startLeft('start');

    expect(left).toStrictEqual({ state, start });
  },
);

test('it leaves, when killed before activation, a store a fresh install refuses', async () => {
  const ctx = await setupTest();

  await ctx.killAt('staged');

  const left = await ctx.startLeft('install');

  expect(left).toStrictEqual({ state: 'staged', start: 'refused' });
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
