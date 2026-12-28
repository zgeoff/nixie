import { expect, onTestFinished, test } from 'bun:test';
import { existsSync, mkdirSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { EVENTS_OWNER } from '@heynixie/events';
import { createTempDir } from '@zgeoff/testing/fs';
import invariant from 'tiny-invariant';
import { startBarnHost } from '../test-utils/start-barn-host.ts';
import { writeBackup } from './write-backup.ts';
import type { BackupRequest } from './write-backup.ts';

async function setupTest() {
  const folder = createTempDir('write-backup').path;
  const dataPath = join(folder, 'nixie.db');

  const barn = await startBarnHost({
    path: dataPath,
    atMs: 1000,
    retry: { kind: 'never' },
    post: () => Promise.resolve('posted'),
  });

  onTestFinished(() => barn.stop());

  const inventory: { listKeptFiles?: NonNullable<BackupRequest['listKeptFiles']> } = {};

  return {
    folder,
    barn,
    inventory,
    write: (
      filesDir: string | null,
      rootKeyPath: string,
      to = 'saved',
      backupDir: string | null = null,
    ) =>
      writeBackup(barn.store, {
        ...inventory,
        folder: join(folder, to),
        dataPath,
        filesDir,
        backupDir,
        rootKeyPath,
        clock: { now: () => 5000, sleep: () => Promise.resolve() },
        ids: {
          uuid: () => crypto.randomUUID(),
          bytes: (count) => crypto.getRandomValues(new Uint8Array(count)),
        },
      }),
  };
}

test('it refuses an incomplete snapshot when the live file is forgotten after copying the store', async () => {
  const ctx = await setupTest();

  const files = join(ctx.folder, 'files');
  const rootKeyPath = join(ctx.folder, 'root.key');

  const saved = await ctx.barn.capability.act('barn.note', { note: 'sealed file' });

  invariant(saved.kind === 'done');
  mkdirSync(files);
  writeFileSync(rootKeyPath, 'a key');
  writeFileSync(join(files, saved.value), 'sealed bytes');

  ctx.inventory.listKeptFiles = async (copy) => {
    const forgotten = await ctx.barn.capability.act('kernel.forget', {
      subject: { type: 'barn.note', id: saved.value },
    });

    invariant(forgotten.kind === 'done');
    rmSync(join(files, saved.value));

    const rows = await copy.withReadTransaction((tx) =>
      EVENTS_OWNER.toTables(tx)
        .selectFrom('events_log')
        .select('subject_id')
        .where('kind', '=', 'barn.noted')
        .where('erased', '=', 0)
        .execute(),
    );

    return rows.map((row) => row.subject_id);
  };

  const answer = await ctx.write(files, rootKeyPath);

  expect({
    answer,
    isWritten: existsSync(join(ctx.folder, 'saved')),
    isPartial: existsSync(join(ctx.folder, 'saved.partial')),
  }).toStrictEqual({
    answer: {
      kind: 'refused',
      reason: 'files-missing',
      detail: expect.stringContaining('lacks 1 of the 1 files'),
    },
    isWritten: false,
    isPartial: false,
  });
});

test('it refuses a backup with files once the root key file is gone from under a running host', async () => {
  const ctx = await setupTest();

  const files = join(ctx.folder, 'files');

  mkdirSync(files);

  const answer = await ctx.write(files, join(ctx.folder, 'moved.key'));

  expect({ answer, isWritten: existsSync(join(ctx.folder, 'saved')) }).toStrictEqual({
    answer: {
      kind: 'refused',
      reason: 'no-root-key',
      detail: expect.stringContaining('moved.key, where no file is'),
    },
    isWritten: false,
  });
});

test('it never looks for the root key when the files live in the store', async () => {
  const ctx = await setupTest();

  // A name longer than any file system takes, which a look would throw at.
  const answer = await ctx.write(null, join(ctx.folder, 'k'.repeat(5000)));

  expect(answer).toStrictEqual({ kind: 'written', copyID: expect.any(String), copyMs: 0 });
});

test.each([
  ['a date and time in the backup folder', 'shared/202612240900'],
  ['a name of your own in the backup folder', 'shared/before-upgrade'],
  ['a name in the backup folder, reached through a link', 'linked/202612240900'],
])('it refuses to write a backup to %s, which nixie clears', async (_case, to) => {
  const ctx = await setupTest();

  const shared = join(ctx.folder, 'shared');

  mkdirSync(shared);
  symlinkSync(shared, join(ctx.folder, 'linked'));

  const answer = await ctx.write(null, join(ctx.folder, 'root.key'), to, shared);

  expect({ answer, made: readdirSync(shared) }).toStrictEqual({
    answer: {
      kind: 'refused',
      reason: 'folder-reserved',
      detail: `${join(ctx.folder, to)} is in ${shared}, the folder that nixie shares with the backup job, and nixie removes old sets from there; name a folder outside it`,
    },
    made: [],
  });
});

test.each([
  ['the files folder', 'files/before-upgrade'],
  ['a folder inside the files folder', 'files/older/before-upgrade'],
  ['the files folder, reached through a link', 'linked/before-upgrade'],
])('it refuses to write a backup with its keys into %s', async (_case, to) => {
  const ctx = await setupTest();

  const files = join(ctx.folder, 'files');
  const rootKeyPath = join(ctx.folder, 'root.key');

  mkdirSync(join(files, 'older'), { recursive: true });
  symlinkSync(files, join(ctx.folder, 'linked'));
  writeFileSync(rootKeyPath, 'a key');

  const answer = await ctx.write(files, rootKeyPath, to);

  expect({ answer, made: readdirSync(files, { recursive: true }) }).toStrictEqual({
    answer: {
      kind: 'refused',
      reason: 'folder-reserved',
      detail: `${join(ctx.folder, to)} is in ${files}, the folder reserved for nixie’s files; name a folder outside it`,
    },
    made: ['older'],
  });
});

test('it writes a backup beside the files folder and the backup folder, under names that start with theirs', async () => {
  const ctx = await setupTest();

  const files = join(ctx.folder, 'files');
  const rootKeyPath = join(ctx.folder, 'root.key');

  mkdirSync(files);
  mkdirSync(join(ctx.folder, 'files-shared'));
  writeFileSync(rootKeyPath, 'a key');

  const answer = await ctx.write(
    files,
    rootKeyPath,
    'files-shared-saved',
    join(ctx.folder, 'files-shared'),
  );

  expect(answer).toStrictEqual({ kind: 'written', copyID: expect.any(String), copyMs: 0 });
});
