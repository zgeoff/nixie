import { expect, test } from 'bun:test';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { formatSetName, parseReceipt } from '@heynixie/backup-set';
import { withFileLock } from '@zgeoff/std/with-file-lock';
import { createTempDir } from '@zgeoff/testing/fs';
import { pickPair } from './fetch/pick-pair.ts';
import { runPublish } from './run-publish.ts';
import { createTestRepository } from './test-utils/create-test-repository.ts';
import type { RepositoryCall } from './test-utils/create-test-repository.ts';
import { writeStagedSet } from './test-utils/write-staged-set.ts';
import { RepositoryError } from './types.ts';

function setupTest() {
  const folder = createTempDir('nixie-backup-job').path;
  const backupDir = join(folder, 'backup');
  const filesDir = join(folder, 'files');

  mkdirSync(backupDir);
  mkdirSync(filesDir);

  const data = createTestRepository('data');
  const keys = createTestRepository('keys');

  return {
    backupDir,
    filesDir,
    data,
    keys,
    stage: (set: number, logSeq: number) => writeStagedSet(backupDir, { set, logSeq }),
    writeFloor: (set: number) => {
      writeFileSync(join(backupDir, 'floor.json'), JSON.stringify({ format: 1, set }));
    },
    run: () =>
      runPublish(
        { data, keys },
        {
          backupDir,
          filesDir,
          retention: { hourly: 24, daily: 7, weekly: 4, monthly: 6 },
        },
      ),
    readReceipt: (set: number) => {
      const path = join(backupDir, formatSetName(set), 'receipt.json');

      return existsSync(path) ? parseReceipt(readFileSync(path, 'utf8')) : null;
    },
    readPair: async () => {
      const [keySnapshots, dataSnapshots] = await Promise.all([
        keys.listSnapshots(),
        data.listSnapshots(),
      ]);

      return pickPair(keySnapshots, dataSnapshots, null);
    },
  };
}

// The calls of one pass, in order. A call that comes twice has its place among its own kind.
test.each<[repository: 'data' | 'keys', call: RepositoryCall, nth: number]>([
  ['keys', 'readSnapshots', 1],
  ['data', 'readSnapshots', 1],
  ['keys', 'writeFile', 1],
  ['data', 'listSnapshots', 1],
  ['data', 'writePaths', 1],
  ['data', 'removeOldSnapshots', 1],
  ['keys', 'listSnapshots', 1],
  ['keys', 'removeSnapshots', 1],
  ['keys', 'listSnapshots', 2],
  ['keys', 'check', 1],
])(
  'it leaves one key snapshot that opens the newest data when a forget lands at each step: %s %s %d',
  async (name, call, nth) => {
    const ctx = setupTest();

    ctx.stage(40, 100);

    await ctx.run();

    ctx.stage(41, 200);

    // nixie puts the floor over the set that waits, then stages one without the forgotten keys.
    const readHasLanded = ctx[name].setHookAt(call, nth, () => {
      ctx.writeFloor(41);
      ctx.stage(42, 300);
    });

    await ctx.run();
    await ctx.run();

    const pair = await ctx.readPair();

    expect({
      hasLanded: readHasLanded(),
      keys: ctx.keys.readMarks().map((mark) => mark?.logSeq),
      pair,
      receipt: ctx.readReceipt(42),
    }).toStrictEqual({
      hasLanded: true,
      keys: [300],
      pair: {
        kind: 'picked',
        keys: expect.objectContaining({ mark: expect.objectContaining({ logSeq: 300 }) }),
        data: expect.objectContaining({ mark: expect.objectContaining({ logSeq: 300 }) }),
      },
      receipt: { format: 1, set: 42, outcome: 'published', publish: expect.any(Number) },
    });
  },
);

test('it ships a set with the files folder, and leaves its receipt', async () => {
  const ctx = setupTest();

  writeFileSync(join(ctx.filesDir, 'kettle'), 'sealed kettle');

  ctx.stage(41, 200);

  const ended = await ctx.run();
  const [snapshot] = await ctx.data.listSnapshots();

  expect({ ended, receipt: ctx.readReceipt(41), snapshot }).toStrictEqual({
    ended: {
      kind: 'ran',
      receipts: [{ format: 1, set: 41, outcome: 'published', publish: 1 }],
      answer: null,
    },
    receipt: { format: 1, set: 41, outcome: 'published', publish: 1 },
    snapshot: {
      snapshotID: 'data-1',
      mark: {
        publish: 1,
        copyID: 'copy-41',
        logSeq: 200,
        lines: [{ lineID: 'first', fromSeq: 0 }],
      },
      paths: [join(ctx.backupDir, '000000000041', 'nixie.db'), ctx.filesDir],
    },
  });
});

test('it removes only its own snapshots when a forget withdraws the set while its data snapshot writes', async () => {
  const ctx = setupTest();

  ctx.stage(40, 100);

  await ctx.run();

  ctx.stage(41, 200);

  ctx.data.setHook((call) => {
    if (call === 'writePaths') {
      ctx.writeFloor(41);
    }
  });

  const ended = await ctx.run();

  expect({
    ended,
    receipt: ctx.readReceipt(41),
    data: ctx.data.readIDs(),
    keys: ctx.keys.readIDs(),
  }).toStrictEqual({
    ended: { kind: 'ran', receipts: [], answer: null },
    receipt: null,
    data: ['data-1'],
    keys: ['keys-1'],
  });
});

test('it still removes the older keys when the data fails, and says why the set failed', async () => {
  const ctx = setupTest();

  ctx.stage(40, 100);

  await ctx.run();

  ctx.stage(41, 200);

  ctx.data.setHook((call) => {
    if (call === 'writePaths') {
      throw new RepositoryError('the shed is full');
    }
  });

  await ctx.run();

  expect({ receipt: ctx.readReceipt(41), keys: ctx.keys.readIDs() }).toStrictEqual({
    receipt: { format: 1, set: 41, outcome: 'failed', failure: 'the shed is full' },
    keys: ['keys-2'],
  });
});

test.each([
  ['the data', 9, 4],
  ['the keys', 4, 9],
])(
  'it counts from the highest publish number of either repo: %s',
  async (_name, inData, inKeys) => {
    const ctx = setupTest();
    const mark = { copyID: 'older', logSeq: 1, lines: [{ lineID: 'first', fromSeq: 0 }] };

    ctx.data.add({ snapshotID: 'older-data', paths: [], mark: { ...mark, publish: inData } });

    ctx.keys.add({
      snapshotID: 'older-keys',
      paths: ['/keys.db'],
      mark: { ...mark, publish: inKeys },
    });

    ctx.stage(41, 200);

    await ctx.run();

    expect(ctx.readReceipt(41)).toMatchObject({ outcome: 'published', publish: 10 });
  },
);

test('it replaces the keys while the data repository is out of reach, by the number of the keys alone', async () => {
  const ctx = setupTest();

  ctx.stage(40, 100);

  await ctx.run();

  ctx.stage(41, 200);

  ctx.data.setHook(() => {
    throw new RepositoryError('no answer');
  });

  await ctx.run();

  expect({ receipt: ctx.readReceipt(41), keys: ctx.keys.readMarks() }).toMatchObject({
    receipt: { outcome: 'failed', failure: 'no answer' },
    keys: [{ publish: 2, logSeq: 200 }],
  });
});

test('it writes no keys when neither repository gives a number', async () => {
  const ctx = setupTest();

  ctx.stage(41, 200);

  ctx.data.setHook(() => {
    throw new RepositoryError('no answer');
  });

  await ctx.run();

  expect({ receipt: ctx.readReceipt(41), keys: ctx.keys.readIDs() }).toMatchObject({
    receipt: { outcome: 'failed', failure: 'no answer' },
    keys: [],
  });
});

test.each([
  [
    'a copy that changed',
    'nixie.db',
    'data at 201',
    "nixie.db of set 41 doesn't match its checksum",
  ],
  [
    'a manifest in an unknown format',
    'manifest.json',
    '{"format":2}',
    "the manifest of set 41 is damaged, or in a format that this job doesn't know",
  ],
])('it fails a set with %s, and ships nothing of it', async (_name, file, text, failure) => {
  const ctx = setupTest();
  const folder = ctx.stage(41, 200);

  writeFileSync(join(folder, file), text);

  await ctx.run();

  expect({ receipt: ctx.readReceipt(41), keys: ctx.keys.readIDs() }).toStrictEqual({
    receipt: { format: 1, set: 41, outcome: 'failed', failure },
    keys: [],
  });
});

test('it publishes no set at or below the floor, and none that was cut short', async () => {
  const ctx = setupTest();

  ctx.stage(41, 200);
  ctx.writeFloor(41);

  mkdirSync(join(ctx.backupDir, '000000000042'));

  const ended = await ctx.run();

  expect({ ended, keys: ctx.keys.readIDs() }).toStrictEqual({
    ended: { kind: 'ran', receipts: [], answer: null },
    keys: [],
  });
});

test("it publishes nothing while it can't read the floor", async () => {
  const ctx = setupTest();

  ctx.stage(41, 200);

  writeFileSync(join(ctx.backupDir, 'floor.json'), 'gate');

  await expect(ctx.run()).rejects.toThrow("floor.json in the backup folder can't be read");

  expect({ receipt: ctx.readReceipt(41), keys: ctx.keys.readIDs() }).toStrictEqual({
    receipt: null,
    keys: [],
  });
});

test('it does nothing while another job holds the folder', async () => {
  const ctx = setupTest();

  ctx.stage(41, 200);

  const held = await withFileLock(join(ctx.backupDir, 'job.lock'), () => ctx.run());

  expect({ held, receipt: ctx.readReceipt(41) }).toMatchObject({
    held: { kind: 'ran', value: { kind: 'locked' } },
    receipt: null,
  });
});

test('it ships nothing when two addresses name one repository, and removes none of what is there', async () => {
  const ctx = setupTest();

  ctx.stage(40, 100);

  await ctx.run();

  ctx.stage(41, 200);

  const retention = { hourly: 24, daily: 7, weekly: 4, monthly: 6 };
  const repositories = { data: ctx.data, keys: ctx.data };

  await runPublish(repositories, {
    backupDir: ctx.backupDir,
    filesDir: ctx.filesDir,
    retention,
  });

  expect({ receipt: ctx.readReceipt(41), left: ctx.data.readIDs() }).toStrictEqual({
    receipt: {
      format: 1,
      set: 41,
      outcome: 'failed',
      failure: 'the data and the keys go to one repository; give the keys one of their own',
    },
    left: ['data-1'],
  });
});

test('it removes nothing from a key repository that holds something else', async () => {
  const ctx = setupTest();

  ctx.keys.add({ snapshotID: 'photos', paths: ['/photos'], mark: null });
  ctx.stage(41, 200);

  await ctx.run();

  expect({ receipt: ctx.readReceipt(41), keys: ctx.keys.readIDs() }).toStrictEqual({
    receipt: {
      format: 1,
      set: 41,
      outcome: 'failed',
      failure:
        'the key repository holds something else than keys, so nothing was removed; give the keys a repository of their own',
    },
    keys: ['photos', 'keys-1'],
  });
});

test('it ships no data that it could not tell from the keys, once the listing fails', async () => {
  const ctx = setupTest();

  ctx.stage(41, 200);

  ctx.data.setHookAt('listSnapshots', 1, () => {
    throw new RepositoryError('no answer');
  });

  await ctx.run();

  expect({ receipt: ctx.readReceipt(41), data: ctx.data.readIDs() }).toStrictEqual({
    receipt: { format: 1, set: 41, outcome: 'failed', failure: 'no answer' },
    data: [],
  });
});

test('it makes no key repository at a new address while the data one holds backups', async () => {
  const ctx = setupTest();
  const mistyped = createTestRepository('mistyped');

  ctx.stage(40, 100);

  await ctx.run();

  ctx.stage(41, 200);

  await runPublish(
    { data: ctx.data, keys: mistyped },
    {
      backupDir: ctx.backupDir,
      filesDir: ctx.filesDir,
      retention: { hourly: 24, daily: 7, weekly: 4, monthly: 6 },
    },
  );

  const made = await mistyped.readSnapshots();

  expect({ made, receipt: ctx.readReceipt(41) }).toStrictEqual({
    made: null,
    receipt: {
      format: 1,
      set: 41,
      outcome: 'failed',
      failure: expect.stringContaining('there are no keys at the address of theirs'),
    },
  });
});

test('it ships nothing to a key repository that is empty while the data one holds backups', async () => {
  const ctx = setupTest();
  const mistyped = createTestRepository('mistyped');

  ctx.stage(40, 100);

  await ctx.run();
  await mistyped.create();

  ctx.stage(41, 200);

  await runPublish(
    { data: ctx.data, keys: mistyped },
    {
      backupDir: ctx.backupDir,
      filesDir: ctx.filesDir,
      retention: { hourly: 24, daily: 7, weekly: 4, monthly: 6 },
    },
  );

  expect({ keys: mistyped.readIDs(), receipt: ctx.readReceipt(41) }).toStrictEqual({
    keys: [],
    receipt: {
      format: 1,
      set: 41,
      outcome: 'failed',
      failure: expect.stringContaining('there are no keys at the address of theirs'),
    },
  });
});

test('it removes the data of a set nixie took back, also when it fails to remove the keys', async () => {
  const ctx = setupTest();

  ctx.stage(40, 100);

  await ctx.run();

  ctx.stage(41, 200);

  ctx.data.setHookAt('writePaths', 1, () => {
    ctx.writeFloor(41);
  });

  ctx.keys.setHookAt('removeSnapshots', 1, () => {
    throw new RepositoryError('no answer');
  });

  await expect(ctx.run()).rejects.toThrow('no answer');

  expect(ctx.data.readIDs()).toStrictEqual(['data-1']);
});

test('it publishes the next set once storage answers again, after a forget withdrew the first set and its data could not be removed', async () => {
  const ctx = setupTest();

  ctx.stage(1, 100);

  ctx.data.setHook((call) => {
    if (call === 'writePaths') {
      ctx.writeFloor(1);
    }

    if (call === 'removeSnapshots') {
      throw new RepositoryError('no answer');
    }
  });

  await expect(ctx.run()).rejects.toThrow('no answer');

  ctx.data.setHook(() => {});
  ctx.stage(2, 200);

  await ctx.run();

  expect(ctx.readReceipt(2)).toStrictEqual({
    format: 1,
    set: 2,
    outcome: 'published',
    publish: expect.any(Number),
  });
});

test("it removes its own snapshots when it can't read the floor after them, and throws", async () => {
  const ctx = setupTest();

  ctx.stage(40, 100);

  await ctx.run();

  ctx.stage(41, 200);

  ctx.data.setHookAt('writePaths', 1, () => {
    writeFileSync(join(ctx.backupDir, 'floor.json'), 'gate');
  });

  await expect(ctx.run()).rejects.toThrow("floor.json in the backup folder can't be read");

  expect({ data: ctx.data.readIDs(), keys: ctx.keys.readIDs() }).toStrictEqual({
    data: ['data-1'],
    keys: ['keys-1'],
  });
});

test('it fails a set that lost a copy, so nixie stages the next', async () => {
  const ctx = setupTest();
  const folder = ctx.stage(41, 200);

  rmSync(join(folder, 'keys.db'));

  await ctx.run();

  expect(ctx.readReceipt(41)).toStrictEqual({
    format: 1,
    set: 41,
    outcome: 'failed',
    failure: 'keys.db of set 41 is missing',
  });
});

test('it fails a set whose files it was not told the folder of', async () => {
  const ctx = setupTest();

  ctx.stage(41, 200);

  await runPublish(
    { data: ctx.data, keys: ctx.keys },
    {
      backupDir: ctx.backupDir,
      filesDir: null,
      retention: { hourly: 24, daily: 7, weekly: 4, monthly: 6 },
    },
  );

  expect(ctx.readReceipt(41)).toStrictEqual({
    format: 1,
    set: 41,
    outcome: 'failed',
    failure: "nixie keeps its files in a folder; set the job's NIXIE_FILES_DIR to it",
  });
});

test.each([
  ['the folder that holds the backup folder', '..', 'folders-overlap'],
  ['a file', 'floor.json', 'no-folder'],
  ['nothing', 'gone', 'no-folder'],
])('it refuses when its files folder is %s', async (_name, path, reason) => {
  const ctx = setupTest();

  ctx.writeFloor(1);

  const ended = await runPublish(
    { data: ctx.data, keys: ctx.keys },
    {
      backupDir: ctx.backupDir,
      filesDir: join(ctx.backupDir, path),
      retention: { hourly: 24, daily: 7, weekly: 4, monthly: 6 },
    },
  );

  expect(ended).toStrictEqual({ kind: 'refused', reason, detail: expect.any(String) });
});
