import { expect, onTestFinished, test } from 'bun:test';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseManifest } from '@heynixie/backup-set';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { runNixieCommand } from '../run-nixie-command.ts';
import { openImpdRuntime } from '../start/open-impd-runtime.ts';
import { writeInstalledStore } from '../test-utils/write-installed-store.ts';

async function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-stage-'));

  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  stack.defer(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const installed = await writeInstalledStore(folder);

  const shared = join(folder, 'shared');

  const run = async (
    argv: readonly string[],
    env: Record<string, string>,
    stopped = Promise.resolve(),
  ) => {
    const lines: string[] = [];

    const code = await runNixieCommand({
      argv,
      fetch,
      env: {
        NIXIE_DATA_PATH: installed.dataPath,
        NIXIE_ROOT_KEY_PATH: installed.rootKeyPath,
        NIXIE_FILES_DIR: join(folder, 'files'),
        ...env,
      },
      print: (line) => {
        lines.push(line);
      },
      stopRequested: stopped,
      readText: (path) => readFile(path, 'utf8'),
      openRuntime: openImpdRuntime,
      readGuestScript: () => Promise.resolve(new Uint8Array(8)),
    });

    return { code, lines };
  };

  const listSets = () =>
    existsSync(shared) ? readdirSync(shared).filter((name) => /^\d{12}$/u.test(name)) : [];

  return {
    folder,
    run,
    listSets,
    stage: () => run(['stage-backup'], {}),

    // Runs nixie until the test ends or stops it, once its host socket answers.
    start: async (env: Record<string, string>) => {
      const stop = Promise.withResolvers<void>();
      const running = run(['start'], env, stop.promise);

      const stopRunning = async () => {
        stop.resolve();

        await running;
      };

      stack.defer(stopRunning);

      await waitFor(async () => {
        const health = await run(['health'], {});

        invariant(health.code === 0, `nixie does not run yet: ${health.lines.join(' ')}`);
      });

      return { stop: stopRunning };
    },
    waitForSet: (name: string) =>
      waitFor(() => {
        invariant(existsSync(join(shared, name, 'complete')), `${name} is not staged yet`);
      }),
    readManifest: (name: string) =>
      parseManifest(readFileSync(join(shared, name, 'manifest.json'), 'utf8')),
    answer: (name: string, receipt: object) => {
      writeFileSync(join(shared, name, 'receipt.json'), JSON.stringify(receipt));
    },
    shared,
  };
}

test('it backs itself up at its start, and refuses another backup with the set that waits', async () => {
  const ctx = await setupTest();

  await ctx.start({ NIXIE_BACKUP_DIR: ctx.shared });
  await ctx.waitForSet('000000000001');

  // The set's record commits after its marker.
  const staged = await waitFor(async () => {
    const asked = await ctx.stage();

    invariant(asked.code === 1, 'the set is not on record yet');

    return asked;
  });

  expect({
    staged,
    sets: ctx.listSets(),
    manifest: ctx.readManifest('000000000001'),
  }).toMatchObject({
    staged: {
      lines: ['refused set-waits: set 1 still waits for the backup job; check that the job runs'],
    },
    sets: ['000000000001'],
    manifest: { set: 1, why: 'schedule' },
  });
});

test('it stages a backup that you ask for on the host, once the job took the last', async () => {
  const ctx = await setupTest();
  const first = await ctx.start({ NIXIE_BACKUP_DIR: ctx.shared });

  await ctx.waitForSet('000000000001');
  await first.stop();

  ctx.answer('000000000001', { format: 1, set: 1, outcome: 'published', publish: 1 });

  await ctx.start({ NIXIE_BACKUP_DIR: ctx.shared });

  await waitFor(() => {
    invariant(ctx.listSets().length === 0, 'the receipt is not on record yet');
  });

  const asked = await ctx.stage();

  await ctx.waitForSet('000000000002');

  expect({ asked, manifest: ctx.readManifest('000000000002') }).toMatchObject({
    asked: {
      code: 0,
      lines: ['nixie makes a backup now, and the backup job ships it when it next looks'],
    },
    manifest: { set: 2, why: 'asked' },
  });
});

test('it says that backups are off, and that no nixie runs', async () => {
  const ctx = await setupTest();
  const stopped = await ctx.stage();

  await ctx.start({ NIXIE_BACKUP_DIR: ctx.shared, NIXIE_BACKUP_EVERY: 'off' });

  const off = await ctx.stage();

  expect([stopped, off]).toStrictEqual([
    { code: 1, lines: [expect.stringMatching(/^refused not-running: /u)] },
    { code: 1, lines: [expect.stringMatching(/^refused off: backups are off/u)] },
  ]);
});

test('it refuses to start with the backup folder inside the files folder', async () => {
  const ctx = await setupTest();

  const backups = join(ctx.folder, 'files', 'backups');

  mkdirSync(backups, { recursive: true });

  const started = await ctx.run(['start'], { NIXIE_BACKUP_DIR: backups });

  expect(started).toStrictEqual({
    code: 1,
    lines: [expect.stringContaining('folders-overlap')],
  });
});
