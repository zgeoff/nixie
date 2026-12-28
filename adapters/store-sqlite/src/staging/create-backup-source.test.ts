import { expect, onTestFinished, test } from 'bun:test';
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { EVENTS_OWNER, openLocalKeyRing } from '@heynixie/events';
import { createTempDir } from '@zgeoff/testing/fs';
import invariant from 'tiny-invariant';
import { BARN_ROOT_KEY, startBarnHost } from '../test-utils/start-barn-host.ts';
import { createBackupSource } from './create-backup-source.ts';

async function setupTest() {
  const folder = createTempDir('stage-files').path;
  const dataPath = join(folder, 'barn.db');
  const rootKeyPath = join(folder, 'key');
  const filesDir = join(folder, 'live');
  const staged = join(folder, 'set');

  const barn = await startBarnHost({
    path: dataPath,
    atMs: 5000,
    retry: { kind: 'never' },
    post: () => Promise.resolve('posted'),
  });

  onTestFinished(async () => {
    await barn.stop();
  });

  const saved = await barn.capability.act('barn.note', { note: 'sealed file' });

  invariant(saved.kind === 'done');
  mkdirSync(filesDir);
  writeFileSync(rootKeyPath, BARN_ROOT_KEY);
  writeFileSync(join(filesDir, saved.value), 'sealed bytes');
  writeFileSync(join(filesDir, 'other'), 'not in this copy');

  const forget = async () => {
    const result = await barn.capability.act('kernel.forget', {
      subject: { type: 'barn.note', id: saved.value },
    });

    invariant(result.kind === 'done');
    rmSync(join(filesDir, saved.value));
  };

  const source = createBackupSource(
    barn.store,
    openLocalKeyRing(BARN_ROOT_KEY),
    {
      dataPath,
      rootKeyPath,
      keptFolder: { filesDir },
      backup: { folder, everyMs: 1000 },
      listKeptFiles: async (copy) => {
        await hooks.beforeList();

        const rows = await copy.withReadTransaction((tx) =>
          EVENTS_OWNER.toTables(tx)
            .selectFrom('events_log')
            .select('subject_id')
            .where('kind', '=', 'barn.noted')
            .where('erased', '=', 0)
            .execute(),
        );

        return rows.map((row) => row.subject_id);
      },
    },
    {
      clock: { now: () => 9000, sleep: () => Promise.resolve() },
      ids: {
        uuid: () => crypto.randomUUID(),
        bytes: (size) => crypto.getRandomValues(new Uint8Array(size)),
      },
      log: () => {},
    },
  );

  const hooks = { beforeList: () => Promise.resolve() };

  return {
    hooks,
    forget,
    removeFolder: () => {
      rmSync(filesDir, { recursive: true });
    },
    removeStagedFile: () => {
      rmSync(join(staged, 'files', saved.value));
    },
    id: saved.value,
    stage: () => source.copyStore(staged),
    check: () => source.openCopy(staged),
    list: () => readdirSync(join(staged, 'files')),
    read: () => readFileSync(join(staged, 'files', saved.value), 'utf8'),
  };
}

test('it keeps the copied bytes available to the job after a live forget', async () => {
  const ctx = await setupTest();
  const mark = await ctx.stage();

  await ctx.forget();

  expect({ missing: mark.lacksFiles, files: ctx.list(), bytes: ctx.read() }).toStrictEqual({
    missing: false,
    files: [ctx.id],
    bytes: 'sealed bytes',
  });
});

test('it still requires the missing snapshot file after a live forget', async () => {
  const ctx = await setupTest();

  await ctx.stage();

  ctx.removeStagedFile();

  await ctx.forget();

  const opened = await ctx.check();

  expect({ opened, files: ctx.list() }).toStrictEqual({
    opened: { kind: 'opens', keptFiles: [ctx.id] },
    files: [],
  });
});

test('it flags a missing files folder so the job keeps earlier copies', async () => {
  const ctx = await setupTest();

  ctx.removeFolder();

  const mark = await ctx.stage();

  expect({ missing: mark.lacksFiles, files: ctx.list() }).toStrictEqual({
    missing: true,
    files: [],
  });
});

test('it flags missing bytes when a forget lands between copying the store and staging the files', async () => {
  const ctx = await setupTest();

  ctx.hooks.beforeList = ctx.forget;

  const mark = await ctx.stage();

  expect({ missing: mark.lacksFiles, files: ctx.list() }).toStrictEqual({
    missing: true,
    files: [],
  });
});
