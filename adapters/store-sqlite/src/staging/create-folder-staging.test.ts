import { expect, test } from 'bun:test';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { Fetched, Manifest, ManifestFacts } from '@heynixie/backup-set';
import { withFileLock } from '@zgeoff/std/with-file-lock';
import { createTempDir } from '@zgeoff/testing/fs';
import { createFolderStaging } from './create-folder-staging.ts';

function setupTest() {
  const shared = join(createTempDir('nixie-staging').path, 'backup');
  const staging = createFolderStaging({ folder: shared });

  return {
    shared,
    staging,
    stage: (set: number) =>
      staging.writeSet(set, (folder) => {
        mkdirSync(folder);
        writeFileSync(join(folder, 'nixie.db'), 'the beds');
        writeFileSync(join(folder, 'keys.db'), 'the keys');

        const facts: ManifestFacts = {
          format: 1,
          set,
          why: 'schedule',
          stagedAtMs: 5000,
          hasFilesFolder: true,
          lacksFiles: false,
          copyID: 'copy-1',
          logSeq: 12,
          lines: [{ lineID: 'first', fromSeq: 0 }],
        };

        return Promise.resolve(facts);
      }),

    // Puts a file into the shared folder, as the job does.
    put: (path: readonly string[], text: string) => {
      mkdirSync(join(shared, ...path.slice(0, -1)), { recursive: true });
      writeFileSync(join(shared, ...path), text);
    },
    readNames: (...path: string[]) => readdirSync(join(shared, ...path)).toSorted(),

    // What the staging makes of the facts and the copies above, as set 41.
    manifest: {
      format: 1,
      set: 41,
      why: 'schedule',
      stagedAtMs: 5000,
      hasFilesFolder: true,
      lacksFiles: false,
      copyID: 'copy-1',
      logSeq: 12,
      lines: [{ lineID: 'first', fromSeq: 0 }],
      copies: [
        {
          name: 'nixie.db',
          bytes: 8,
          sha256: new Bun.CryptoHasher('sha256').update('the beds').digest('hex'),
        },
        {
          name: 'keys.db',
          bytes: 8,
          sha256: new Bun.CryptoHasher('sha256').update('the keys').digest('hex'),
        },
      ],
    } satisfies Manifest,
  };
}

test('it lists a set it wrote, with the size and checksum of each copy', async () => {
  const ctx = setupTest();

  await ctx.stage(41);

  const sets = await ctx.staging.listSets();

  expect({ sets, files: ctx.readNames('000000000041') }).toStrictEqual({
    sets: [{ set: 41, manifest: ctx.manifest, receipt: null }],
    files: ['complete', 'keys.db', 'manifest.json', 'nixie.db'],
  });
});

test('it removes the copies when the copy fails before its marker', async () => {
  const ctx = setupTest();

  // Beside the folder first, as the store's copy goes.
  const writing = ctx.staging.writeSet(41, (folder) => {
    mkdirSync(`${folder}.partial`);

    return Promise.reject(new Error('the disk is full'));
  });

  await expect(writing).rejects.toThrow('the disk is full');

  expect(ctx.readNames()).toStrictEqual([]);
});

test('it removes a copy that a stopped nixie was writing, before the next set', async () => {
  const ctx = setupTest();

  ctx.put(['000000000040.partial', 'nixie.db'], 'half of a store');

  await ctx.stage(41);

  expect(ctx.readNames()).toStrictEqual(['000000000041']);
});

test.each([
  ['its marker is missing', 'complete', undefined],
  ['its manifest is in an older format', 'manifest.json', '{"format":0,"set":41}'],
])('it lists a set with no manifest when %s', async (_name, file, text) => {
  const ctx = setupTest();

  const files = {
    'manifest.json': JSON.stringify(ctx.manifest),
    complete: '',
    ...(text === undefined ? {} : { [file]: text }),
  };

  for (const [name, body] of Object.entries(files)) {
    if (name !== file || text !== undefined) {
      ctx.put(['000000000041', name], body);
    }
  }

  const sets = await ctx.staging.listSets();

  expect(sets).toStrictEqual([{ set: 41, manifest: null, receipt: null }]);
});

test('it lists no set before the folder exists', async () => {
  const ctx = setupTest();

  const sets = await ctx.staging.listSets();

  expect(sets).toStrictEqual([]);
});

test('it refuses to list the sets when a receipt cannot be read', async () => {
  const ctx = setupTest();

  await ctx.stage(41);

  ctx.put(['000000000041', 'receipt.json', 'a-folder'], '');

  await expect(ctx.staging.listSets()).rejects.toMatchObject({ code: 'EISDIR' });
});

test('it leaves a set while the job holds the lock, and removes it afterwards', async () => {
  const ctx = setupTest();

  await ctx.stage(41);

  const during = await withFileLock(join(ctx.shared, 'job.lock'), () => ctx.staging.removeSet(41));

  const names = ctx.readNames();

  const after = await ctx.staging.removeSet(41);

  expect({ during, names, after, left: ctx.readNames() }).toStrictEqual({
    during: { kind: 'ran', value: 'job-running' },
    names: ['000000000041', 'job.lock'],
    after: 'removed',
    left: ['job.lock'],
  });
});

test('it reads the floor it wrote, and 0 before it wrote one', async () => {
  const ctx = setupTest();

  const before = await ctx.staging.readFloor();

  await ctx.staging.writeFloor(41);

  expect({ before, after: await ctx.staging.readFloor() }).toStrictEqual({ before: 0, after: 41 });
});

test('it refuses a damaged floor, because a set may be below it', async () => {
  const ctx = setupTest();

  ctx.put(['floor.json'], '{"format":1,');

  await expect(ctx.staging.readFloor()).rejects.toThrow('damaged');
});

test('it reads back when it asked for a fetch, until it clears it', async () => {
  const ctx = setupTest();

  await ctx.staging.askForFetch(1700);

  const asked = await ctx.staging.readAskedFetch();

  await ctx.staging.clearFetch();

  expect({
    asked,
    cleared: await ctx.staging.readAskedFetch(),
    isLeft: existsSync(join(ctx.shared, 'restore-check')),
  }).toStrictEqual({ asked: 1700, cleared: null, isLeft: false });
});

test.each<[string, string, Fetched | null]>([
  [
    'a pair',
    '{"format":1,"askedAtMs":1700,"outcome":"fetched","fileNames":["kettle"]}',
    { kind: 'pair', folder: 'restore-check-fetch/pair', fileNames: ['kettle'] },
  ],
  [
    'a failure',
    '{"format":1,"askedAtMs":1700,"outcome":"failed","failure":"no keys"}',
    { kind: 'failed', failure: 'no keys' },
  ],
  [
    'a failure for an answer cut short',
    '{"format":1,',
    { kind: 'failed', failure: "the backup job's answer can't be read" },
  ],
  [
    'nothing for the answer to an earlier request',
    '{"format":1,"askedAtMs":1600,"outcome":"fetched","fileNames":[]}',
    null,
  ],
])("it reads %s from the job's answer", async (_name, answer, fetched) => {
  const ctx = setupTest();

  await ctx.staging.askForFetch(1700);

  ctx.put(['restore-check-fetch', 'answer.json'], answer);

  const read = await ctx.staging.readFetched(1700);

  const named =
    read?.kind === 'pair' ? { ...read, folder: relative(ctx.shared, read.folder) } : read;

  expect(named).toStrictEqual(fetched);
});

test('it writes a manifest that names no path of this machine', async () => {
  const ctx = setupTest();

  await ctx.stage(41);

  const text = readFileSync(join(ctx.shared, '000000000041', 'manifest.json'), 'utf8');

  expect(text).not.toContain(ctx.shared);
});
