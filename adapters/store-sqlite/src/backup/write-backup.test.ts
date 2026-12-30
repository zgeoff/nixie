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

  const time = { nowMs: 5000 };

  const inventory: { listKeptFiles: BackupRequest['listKeptFiles'] } = {
    listKeptFiles: () => Promise.resolve([]),
  };

  return {
    folder,
    barn,
    inventory,
    time,
    write: (filesDir: string, to = 'saved') =>
      writeBackup(barn.store, {
        ...inventory,
        folder: join(folder, to),
        dataPath,
        filesDir,
        clock: { now: () => time.nowMs, sleep: () => Promise.resolve() },
        ids: {
          uuid: () => crypto.randomUUID(),
          bytes: (count) => crypto.getRandomValues(new Uint8Array(count)),
        },
      }),
  };
}

test('it refuses a snapshot when its only file is forgotten after copying the store', async () => {
  const ctx = await setupTest();

  const files = join(ctx.folder, 'files');

  const saved = await ctx.barn.capability.act('barn.note', { note: 'sealed file' });

  invariant(saved.kind === 'done');
  mkdirSync(files);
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

    return rows.map((row) => ({
      name: row.subject_id,
      sealedBytes: 12,
      mediaType: 'image/png',
      uploadedAtMs: 1000,
    }));
  };

  const answer = await ctx.write(files);

  expect({
    answer,
    isWritten: existsSync(join(ctx.folder, 'saved')),
    isPartial: existsSync(join(ctx.folder, 'saved.partial')),
  }).toStrictEqual({
    answer: {
      kind: 'refused',
      reason: 'files-missing',
      detail: expect.stringContaining('holds none of the 1 files'),
    },
    isWritten: false,
    isPartial: false,
  });
});

test('it leaves no copy of the keys when another program takes the folder name meanwhile', async () => {
  const ctx = await setupTest();

  ctx.inventory.listKeptFiles = () => {
    mkdirSync(join(ctx.folder, 'saved', 'seeds'), { recursive: true });

    return Promise.resolve([]);
  };

  const files = join(ctx.folder, 'files');

  mkdirSync(files);

  const [ended] = await Promise.allSettled([ctx.write(files)]);

  expect({
    status: ended.status,
    isPartial: existsSync(join(ctx.folder, 'saved.partial')),
    saved: readdirSync(join(ctx.folder, 'saved')),
  }).toStrictEqual({ status: 'rejected', isPartial: false, saved: ['seeds'] });
});

test.each([
  ['the files folder', 'files/before-upgrade'],
  ['a folder inside the files folder', 'files/older/before-upgrade'],
  ['the files folder, reached through a link', 'linked/before-upgrade'],
])('it refuses to write a backup with its keys into %s', async (_case, to) => {
  const ctx = await setupTest();

  const files = join(ctx.folder, 'files');

  mkdirSync(join(files, 'older'), { recursive: true });
  symlinkSync(files, join(ctx.folder, 'linked'));

  const answer = await ctx.write(files, to);

  expect({ answer, made: readdirSync(files, { recursive: true }) }).toStrictEqual({
    answer: {
      kind: 'refused',
      reason: 'folder-reserved',
      detail: `${join(ctx.folder, to)} is in ${files}, the folder reserved for nixie’s files; name a folder outside it`,
    },
    made: ['older'],
  });
});

test('it writes a backup beside the files folder, under a name that starts with its name', async () => {
  const ctx = await setupTest();

  const files = join(ctx.folder, 'files');

  mkdirSync(files);

  const answer = await ctx.write(files, 'files-saved');

  expect(answer).toStrictEqual({
    kind: 'written',
    copyID: expect.any(String),
    copyMs: 0,
    files: { kept: 0, missing: [] },
  });
});

test('it copies only the files kept by the snapshot and leaves a completed upload in place', async () => {
  const ctx = await setupTest();

  const files = join(ctx.folder, 'files');

  mkdirSync(files);
  writeFileSync(join(files, 'beans'), 'sealed bytes');
  writeFileSync(join(files, 'draft'), 'a completed upload');

  ctx.inventory.listKeptFiles = () =>
    Promise.resolve([
      { name: 'beans', sealedBytes: 12, mediaType: 'image/png', uploadedAtMs: 1000 },
    ]);

  await ctx.write(files);

  expect({
    backup: readdirSync(join(ctx.folder, 'saved', 'files')),
    source: readdirSync(files).toSorted(),
  }).toStrictEqual({ backup: ['beans'], source: ['beans', 'draft'] });
});

test('it measures the backup through the attachment stage', async () => {
  const ctx = await setupTest();

  const files = join(ctx.folder, 'files');

  mkdirSync(files);
  writeFileSync(join(files, 'beans'), 'sealed bytes');

  ctx.inventory.listKeptFiles = () => {
    ctx.time.nowMs += 2500;

    return Promise.resolve([
      { name: 'beans', sealedBytes: 12, mediaType: 'image/png', uploadedAtMs: 1000 },
    ]);
  };

  const answer = await ctx.write(files);

  expect(answer).toStrictEqual({
    kind: 'written',
    copyID: expect.any(String),
    copyMs: 2500,
    files: { kept: 1, missing: [] },
  });
});
