import { expect, test } from 'bun:test';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { toSettledResult } from '@zgeoff/std';
import { createTempDir } from '@zgeoff/testing/fs';
import { runPublish } from '../run-publish.ts';
import { createTestRepository } from '../test-utils/create-test-repository.ts';
import { writeStagedSet } from '../test-utils/write-staged-set.ts';
import { RepositoryError } from '../types.ts';
import { runFetch } from './run-fetch.ts';

function setupTest() {
  const folder = createTempDir('nixie-backup-job').path;
  const backupDir = join(folder, 'backup');
  const filesDir = join(folder, 'files');
  const to = join(folder, 'fetched');

  mkdirSync(backupDir);
  mkdirSync(filesDir);
  writeFileSync(join(filesDir, 'kettle'), 'sealed kettle');

  const repositories = { data: createTestRepository('data'), keys: createTestRepository('keys') };

  return {
    ...repositories,
    folder,
    backupDir,
    filesDir,
    to,
    publish: async (set: number, logSeq: number) => {
      writeStagedSet(backupDir, { set, logSeq });

      await runPublish(repositories, {
        backupDir,
        filesDir,
        retention: { hourly: 24, daily: 7, weekly: 4, monthly: 6 },
      });
    },
    fetch: (dataSnapshotID: string | null = null) =>
      runFetch(repositories, { to, dataSnapshotID, backupDir: null, filesDir: null }),
    runBeside: (name: string) =>
      runFetch(repositories, {
        to: join(folder, name),
        dataSnapshotID: null,
        backupDir,
        filesDir,
      }),
    readFetched: () => ({
      names: readdirSync(to).toSorted(),
      data: readFileSync(join(to, 'nixie.db'), 'utf8'),
      keys: readFileSync(join(to, 'keys.db'), 'utf8'),
      files: readdirSync(join(to, 'files')),
    }),
    readHasPartial: () => existsSync(`${to}.partial`),
  };
}

test('it fetches the newest pair with the files into a new folder', async () => {
  const ctx = setupTest();

  await ctx.publish(1, 100);
  await ctx.publish(2, 200);

  const ended = await ctx.fetch();

  expect({ ended, fetched: ctx.readFetched(), hasPartial: ctx.readHasPartial() }).toStrictEqual({
    ended: { kind: 'fetched', folder: ctx.to, dataSnapshotID: 'data-2-finished' },
    fetched: {
      names: ['files', 'keys.db', 'nixie.db'],
      data: 'data at 200',
      keys: 'keys at 200',
      files: ['kettle'],
    },
    hasPartial: false,
  });
});

test('it fetches the named copy with its own keys after a later publication', async () => {
  const ctx = setupTest();

  await ctx.publish(1, 100);
  await ctx.publish(2, 200);
  await ctx.fetch('data-1-finished');

  expect(ctx.readFetched()).toMatchObject({ data: 'data at 100', keys: 'keys at 100' });
});

test('it fetches the previous complete pair on a manual request when the newest keys are missing', async () => {
  const ctx = setupTest();

  await ctx.publish(1, 100);
  await ctx.publish(2, 200);
  await ctx.keys.removeSnapshots(['keys-2']);
  await ctx.fetch();

  expect(ctx.readFetched()).toMatchObject({ data: 'data at 100', keys: 'keys at 100' });
});

test('it picks again when a publish lands during the fetch', async () => {
  const ctx = setupTest();

  await ctx.publish(1, 100);

  const landed = { isDone: false };

  ctx.data.setHook(async (call) => {
    if (call === 'restore' && !landed.isDone) {
      landed.isDone = true;

      await ctx.publish(2, 200);
    }
  });

  await ctx.fetch();

  expect(ctx.readFetched()).toMatchObject({ data: 'data at 200', keys: 'keys at 200' });
});

test('it gives up when a newer backup lands during each try', async () => {
  const ctx = setupTest();
  const sets = { last: 1 };

  await ctx.publish(1, 100);

  ctx.data.setHook(async (call) => {
    if (call === 'restore') {
      sets.last += 1;

      await ctx.publish(sets.last, sets.last * 100);
    }
  });

  const ended = await ctx.fetch();

  expect({ ended, isThere: existsSync(ctx.to) }).toStrictEqual({
    ended: {
      kind: 'refused',
      reason: 'keys-replaced',
      detail: 'the selected backup changed during each try; try again',
    },
    isThere: false,
  });
});

test('it leaves a folder that a failed fetch cut short under its unfinished name, and refuses to go on in it', async () => {
  const ctx = setupTest();

  await ctx.publish(1, 100);

  ctx.data.setHook((call) => {
    if (call === 'restore') {
      throw new RepositoryError('the line dropped');
    }
  });

  await expect(ctx.fetch()).rejects.toThrow('the line dropped');

  const again = await ctx.fetch();

  expect({ again, isThere: existsSync(ctx.to) }).toStrictEqual({
    again: {
      kind: 'refused',
      reason: 'unfinished',
      detail: `${ctx.to}.partial is there already, from a fetch that is running or was cut short; delete it once none runs, then try again`,
    },
    isThere: false,
  });
});

test('it lets one of two fetches into a folder at once', async () => {
  const ctx = setupTest();

  await ctx.publish(1, 100);

  const ended = await Promise.all([ctx.fetch(), ctx.fetch()]);

  expect(ended.map((end) => end.kind)).toIncludeSameMembers(['fetched', 'refused']);
});

test('it leaves no folder behind when storage holds no backup', async () => {
  const ctx = setupTest();

  await ctx.data.create();
  await ctx.keys.create();

  const ended = await ctx.fetch();

  expect({ ended, hasPartial: ctx.readHasPartial() }).toMatchObject({
    ended: { kind: 'refused', reason: 'no-key-snapshot' },
    hasPartial: false,
  });
});

test('it fetches into an empty folder that is there, and lets nobody else read the parts', async () => {
  const ctx = setupTest();

  await ctx.publish(1, 100);

  mkdirSync(ctx.to);

  const before = statSync(ctx.to).ino;

  const ended = await ctx.fetch();

  expect({
    ended,
    fetched: ctx.readFetched(),
    modes: ['keys.db', 'nixie.db', 'files'].map((name) =>
      (statSync(join(ctx.to, name)).mode & 0o777).toString(8),
    ),
    isSameFolder: statSync(ctx.to).ino === before,
    hasPartial: ctx.readHasPartial(),
  }).toStrictEqual({
    ended: { kind: 'fetched', folder: ctx.to, dataSnapshotID: 'data-1-finished' },
    fetched: {
      names: ['files', 'keys.db', 'nixie.db'],
      data: 'data at 100',
      keys: 'keys at 100',
      files: ['kettle'],
    },
    modes: ['600', '600', '700'],
    isSameFolder: true,
    hasPartial: false,
  });
});

test('it leaves an empty folder empty when storage holds no backup', async () => {
  const ctx = setupTest();

  await ctx.data.create();
  await ctx.keys.create();

  mkdirSync(ctx.to);

  const ended = await ctx.fetch();

  expect({ ended, names: readdirSync(ctx.to) }).toMatchObject({
    ended: { kind: 'refused', reason: 'no-key-snapshot' },
    names: [],
  });
});

test('it leaves no data in an empty folder that a failed fetch cut short, and refuses to go on in it', async () => {
  const ctx = setupTest();

  await ctx.publish(1, 100);

  mkdirSync(ctx.to);

  ctx.data.setHook((call) => {
    if (call === 'restore') {
      throw new RepositoryError('the line dropped');
    }
  });

  await toSettledResult(ctx.fetch());

  const again = await ctx.fetch();

  expect({ again, names: readdirSync(ctx.to) }).toStrictEqual({
    again: {
      kind: 'refused',
      reason: 'unfinished',
      detail: `${ctx.to} holds fetch.partial, from a fetch that is running or was cut short; once none runs, delete what that fetch left there, then try again`,
    },
    names: ['fetch.partial'],
  });
});

test('it keeps a file that came into the empty folder during the fetch, and refuses', async () => {
  const ctx = setupTest();

  await ctx.publish(1, 100);

  mkdirSync(ctx.to);

  ctx.data.setHook((call) => {
    if (call === 'restore') {
      writeFileSync(join(ctx.to, 'keys.db'), 'the shed key');
    }
  });

  const ended = await ctx.fetch();

  expect({
    ended,
    names: readdirSync(ctx.to),
    keys: readFileSync(join(ctx.to, 'keys.db'), 'utf8'),
  }).toStrictEqual({
    ended: {
      kind: 'refused',
      reason: 'folder-exists',
      detail: `${ctx.to} is a file or holds something already; name an empty folder, or one that doesn't exist yet`,
    },
    names: ['keys.db'],
    keys: 'the shed key',
  });
});

test('it lets one of two fetches into an empty folder at once', async () => {
  const ctx = setupTest();

  await ctx.publish(1, 100);

  mkdirSync(ctx.to);

  const ended = await Promise.all([ctx.fetch(), ctx.fetch()]);

  expect(ended.map((end) => end.kind)).toIncludeSameMembers(['fetched', 'refused']);
  expect(ctx.readFetched().names).toStrictEqual(['files', 'keys.db', 'nixie.db']);
});

test('it refuses a folder that holds something, and leaves it as it was', async () => {
  const ctx = setupTest();

  mkdirSync(ctx.to);
  writeFileSync(join(ctx.to, 'notes.txt'), 'the shed key');

  const ended = await ctx.fetch();

  expect({ ended, names: readdirSync(ctx.to) }).toMatchObject({
    ended: { kind: 'refused', reason: 'folder-exists' },
    names: ['notes.txt'],
  });
});

test('it refuses a file that is there', async () => {
  const ctx = setupTest();

  writeFileSync(ctx.to, 'the shed key');

  const ended = await ctx.fetch();

  expect(ended).toMatchObject({ kind: 'refused', reason: 'folder-exists' });
});

test.each([
  ['a date and time in the backup folder', 'backup/202612240900'],
  ['a name of your own in the backup folder', 'backup/older/before-upgrade'],
  ['a name in the backup folder, reached through a link', 'linked/202612240900'],
])('it refuses to fetch into %s, which nixie clears', async (_case, name) => {
  const ctx = setupTest();

  await ctx.publish(1, 100);

  symlinkSync(ctx.backupDir, join(ctx.folder, 'linked'));

  const before = readdirSync(ctx.backupDir);

  const ended = await ctx.runBeside(name);

  expect({ ended, names: readdirSync(ctx.backupDir) }).toStrictEqual({
    ended: {
      kind: 'refused',
      reason: 'folder-reserved',
      detail: `${join(ctx.folder, name)} is in ${ctx.backupDir}, the folder that nixie shares with the backup job, and nixie removes old sets from there; name a folder outside it`,
    },
    names: before,
  });
});

test.each([
  ['the files folder', 'files/fetched'],
  ['a new folder inside the files folder', 'files/older/fetched'],
  ['the files folder, reached through a link', 'linked/older/fetched'],
])('it refuses to fetch the keys into %s', async (_case, name) => {
  const ctx = setupTest();

  await ctx.publish(1, 100);

  symlinkSync(ctx.filesDir, join(ctx.folder, 'linked'));

  const ended = await ctx.runBeside(name);

  expect({ ended, names: readdirSync(ctx.filesDir) }).toStrictEqual({
    ended: {
      kind: 'refused',
      reason: 'folder-reserved',
      detail: `${join(ctx.folder, name)} is in ${ctx.filesDir}, the folder reserved for nixie’s files; name a folder outside it`,
    },
    names: ['kettle'],
  });
});

test('it fetches into a folder whose name only starts with that of the files folder', async () => {
  const ctx = setupTest();

  await ctx.publish(1, 100);

  const ended = await ctx.runBeside('files-fetched');

  expect(ended).toStrictEqual({
    kind: 'fetched',
    folder: join(ctx.folder, 'files-fetched'),
    dataSnapshotID: 'data-1-finished',
  });
});
