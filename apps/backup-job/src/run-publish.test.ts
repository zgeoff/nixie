import { expect, test } from 'bun:test';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { formatSetName, parseReceipt } from '@heynixie/backup-set';
import type { Manifest } from '@heynixie/backup-set';
import { withFileLock } from '@zgeoff/std/with-file-lock';
import { createTempDir } from '@zgeoff/testing/fs';
import { pickPair } from './fetch/pick-pair.ts';
import { runPublish } from './run-publish.ts';
import { buildMockSnapshotMark } from './test-utils/build-mock-snapshot-mark.ts';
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
    stage: (set: number, logSeq: number, lacksFiles = false) => {
      const staged = writeStagedSet(backupDir, { set, logSeq, lacksFiles, stagedFiles: [] });

      mkdirSync(join(staged, 'files'));

      return staged;
    },
    stageOnLines: (set: number, logSeq: number, lines: Manifest['lines']) =>
      writeStagedSet(backupDir, { set, logSeq, lines }),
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
  ['data', 'finishSnapshot', 1],
  ['data', 'listSnapshots', 2],
  ['data', 'removeOldSnapshots', 1],
  ['keys', 'listSnapshots', 1],
  ['keys', 'prune', 1],
  ['keys', 'listSnapshots', 2],
  ['keys', 'readHasLeftovers', 1],
  ['keys', 'check', 1],
])(
  'it keeps all three pairs when the next set arrives at each step: %s %s %d',
  async (name, call, nth) => {
    const ctx = setupTest();

    ctx.stage(40, 100);

    await ctx.run();

    ctx.stage(41, 200);

    const readHasLanded = ctx[name].setHookAt(call, nth, () => {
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
      keys: [100, 200, 300],
      pair: {
        kind: 'picked',
        keys: expect.objectContaining({ mark: expect.objectContaining({ logSeq: 300 }) }),
        data: expect.objectContaining({ mark: expect.objectContaining({ logSeq: 300 }) }),
      },
      receipt: { format: 1, set: 42, outcome: 'published', publish: expect.any(Number) },
    });
  },
);

test('it keeps the last complete pair when a file disappears from staging before upload', async () => {
  const ctx = setupTest();

  ctx.stage(1, 100);

  await ctx.run();

  const folder = writeStagedSet(ctx.backupDir, { set: 2, logSeq: 200, stagedFiles: ['kettle'] });

  mkdirSync(join(folder, 'files'));
  writeFileSync(join(folder, 'files', 'spade'), 'unrelated');

  const calls: RepositoryCall[] = [];

  ctx.data.setHook((call) => {
    calls.push(call);
  });

  await ctx.run();

  const pair = await ctx.readPair();

  expect(ctx.readReceipt(2)?.outcome).toBe('failed');
  expect(calls).not.toContain('removeOldSnapshots');
  expect(pair).toMatchObject({ kind: 'picked', data: { mark: { set: 1 } } });
});

test('it ships the staged files and answers the restore check after the live folder disappears', async () => {
  const ctx = setupTest();
  const folder = writeStagedSet(ctx.backupDir, { set: 1, logSeq: 100, stagedFiles: ['kettle'] });
  const files = join(folder, 'files');

  mkdirSync(files);
  writeFileSync(join(files, 'kettle'), 'sealed kettle');
  rmSync(ctx.filesDir, { recursive: true });
  mkdirSync(join(ctx.backupDir, 'restore-check'));

  writeFileSync(
    join(ctx.backupDir, 'restore-check', 'request.json'),
    JSON.stringify({ format: 1, askedAtMs: 5000 }),
  );

  const ended = await ctx.run();

  expect(ended).toStrictEqual({
    kind: 'ran',
    receipts: [{ format: 1, set: 1, outcome: 'published', publish: 1 }],
    answer: { format: 1, askedAtMs: 5000, outcome: 'fetched', fileNames: ['kettle'] },
  });
});

test('it ships a legacy set with the live files folder without rotating any older backups', async () => {
  const ctx = setupTest();

  writeFileSync(join(ctx.filesDir, 'kettle'), 'sealed kettle');
  writeStagedSet(ctx.backupDir, { set: 41, logSeq: 200 });

  const calls: RepositoryCall[] = [];

  ctx.data.setHook((call) => {
    calls.push(call);
  });

  const ended = await ctx.run();

  expect(calls).not.toContain('removeOldSnapshots');

  const [snapshot] = await ctx.data.listSnapshots();

  expect({ ended, receipt: ctx.readReceipt(41), snapshot }).toStrictEqual({
    ended: {
      kind: 'ran',
      receipts: [{ format: 1, set: 41, outcome: 'published', publish: 1 }],
      answer: null,
    },
    receipt: { format: 1, set: 41, outcome: 'published', publish: 1 },
    snapshot: {
      snapshotID: 'data-1-finished',
      shippedAtMs: 1000,
      isUnfinished: false,
      mark: {
        paired: true,
        publish: 1,
        copyID: 'copy-41',
        logSeq: 200,
        lines: [{ lineID: 'first', fromSeq: 0 }],
        set: 41,
        why: 'schedule',
      },
      paths: [join(ctx.backupDir, '000000000041', 'nixie.db'), ctx.filesDir],
    },
  });
});

test.each([
  { lacksFiles: true, thinned: 0 },
  { lacksFiles: false, thinned: 1 },
])(
  'it thins out the older data $thinned times when nixie staged the set with lacksFiles $lacksFiles, and keeps the keys of retained data',
  async (row) => {
    const ctx = setupTest();

    ctx.stage(40, 100);

    await ctx.run();

    ctx.stage(41, 200, row.lacksFiles);

    const calls: RepositoryCall[] = [];

    ctx.data.setHook((call) => {
      calls.push(call);
    });

    await ctx.run();

    expect({
      receipt: ctx.readReceipt(41),
      thinned: calls.filter((call) => call === 'removeOldSnapshots').length,
      data: ctx.data.readIDs(),
      keys: ctx.keys.readIDs(),
    }).toStrictEqual({
      receipt: { format: 1, set: 41, outcome: 'published', publish: 2 },
      thinned: row.thinned,
      data: ['data-1-finished', 'data-2-finished'],
      keys: ['keys-1', 'keys-2'],
    });
  },
);

test('it keeps the older keys when the data fails, and says why the set failed', async () => {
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
    keys: ['keys-1', 'keys-2'],
  });
});

test.each([
  ['the data', 9, 4],
  ['the keys', 4, 9],
])(
  'it counts from the highest publish number of either repo: %s',
  async (_name, inData, inKeys) => {
    const ctx = setupTest();
    const mark = buildMockSnapshotMark({ copyID: 'older', logSeq: 1 });

    ctx.data.add({
      snapshotID: 'older-data',
      paths: [],
      isUnfinished: false,
      mark: { ...mark, publish: inData },
    });

    ctx.keys.add({
      snapshotID: 'older-keys',
      paths: ['/keys.db'],
      isUnfinished: false,
      mark: { ...mark, publish: inKeys },
    });

    ctx.stage(41, 200);

    await ctx.run();

    expect(ctx.readReceipt(41)).toMatchObject({ outcome: 'published', publish: 10 });
  },
);

test('it writes no keys while the data repository is out of reach, by the number of the keys alone', async () => {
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
    keys: [{ publish: 1, logSeq: 100 }],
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
    left: ['data-1-finished'],
  });
});

test('it removes nothing from a key repository that holds something else', async () => {
  const ctx = setupTest();

  ctx.keys.add({ snapshotID: 'photos', paths: ['/photos'], isUnfinished: false, mark: null });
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

test('it ships nothing of a new store over the keys of another one, and says how to go on', async () => {
  const ctx = setupTest();

  ctx.stage(40, 100);

  await ctx.run();

  ctx.stageOnLines(41, 200, [{ lineID: 'other', fromSeq: 0 }]);

  await ctx.run();

  expect({
    receipt: ctx.readReceipt(41),
    data: ctx.data.readIDs(),
    keys: ctx.keys.readIDs(),
  }).toStrictEqual({
    receipt: {
      format: 1,
      set: 41,
      outcome: 'failed',
      failure:
        'the key repository holds the only keys to the backups of another nixie, or of a store you had before, so this set must not replace them; restore the newest of those backups to go on from it, or give the data and the keys new repositories to start afresh',
    },
    data: ['data-1-finished'],
    keys: ['keys-1'],
  });
});

test('it also keeps the keys of a store that was restored from their backup', async () => {
  const ctx = setupTest();

  ctx.stage(40, 100);

  await ctx.run();

  ctx.stageOnLines(41, 200, [
    { lineID: 'first', fromSeq: 0 },
    { lineID: 'second', fromSeq: 101 },
  ]);

  await ctx.run();

  expect({ receipt: ctx.readReceipt(41), keys: ctx.keys.readIDs() }).toStrictEqual({
    receipt: { format: 1, set: 41, outcome: 'published', publish: 2 },
    keys: ['keys-1', 'keys-2'],
  });
});

test('it ships nothing over keys that carry no line of history', async () => {
  const ctx = setupTest();

  ctx.keys.add({ snapshotID: 'unmarked', paths: ['/keys.db'], isUnfinished: false, mark: null });
  ctx.stage(41, 200);

  await ctx.run();

  expect({ receipt: ctx.readReceipt(41), keys: ctx.keys.readIDs() }).toStrictEqual({
    receipt: {
      format: 1,
      set: 41,
      outcome: 'failed',
      failure: expect.stringContaining('the only keys to the backups of another nixie'),
    },
    keys: ['unmarked'],
  });
});

test('it keeps the keys that another nixie writes while the set ships', async () => {
  const ctx = setupTest();

  ctx.stage(41, 200);

  ctx.data.setHookAt('writePaths', 1, () => {
    ctx.keys.add({
      snapshotID: 'other-keys',
      paths: ['/keys.db'],
      isUnfinished: false,
      mark: buildMockSnapshotMark({ copyID: 'copy-9', lines: [{ lineID: 'other', fromSeq: 0 }] }),
    });
  });

  await ctx.run();

  expect({ receipt: ctx.readReceipt(41), keys: ctx.keys.readIDs() }).toStrictEqual({
    receipt: {
      format: 1,
      set: 41,
      outcome: 'failed',
      failure: expect.stringContaining('the only keys to the backups of another nixie'),
    },
    keys: ['keys-1', 'other-keys'],
  });
});

test('it leaves older keys in place when given another data repository', async () => {
  const ctx = setupTest();

  ctx.stage(1, 100);

  await ctx.run();

  const other = createTestRepository('other');

  ctx.stage(2, 200);

  await runPublish(
    { data: other, keys: ctx.keys },
    {
      backupDir: ctx.backupDir,
      filesDir: ctx.filesDir,
      retention: { hourly: 24, daily: 7, weekly: 4, monthly: 6 },
    },
  );

  const pair = await ctx.readPair();

  expect(pair).toMatchObject({
    kind: 'picked',
    keys: { snapshotID: 'keys-1' },
    data: { snapshotID: 'data-1-finished' },
  });
});

test('it keeps legacy keys that can open older data in a different repository after rotation', async () => {
  const ctx = setupTest();
  const other = createTestRepository('other');

  other.add({
    snapshotID: 'older-data',
    paths: [],
    isUnfinished: false,
    mark: buildMockSnapshotMark({ publish: 1, logSeq: 50 }),
  });

  const mark = buildMockSnapshotMark({ publish: 2, logSeq: 100, copyID: 'copy-2', set: 2 });

  ctx.keys.add({
    snapshotID: 'legacy-keys',
    paths: ['/keys.db'],
    isUnfinished: false,
    mark,
  });

  ctx.data.add({
    snapshotID: 'legacy-data',
    paths: [],
    isUnfinished: false,
    mark,
  });

  ctx.stage(3, 200);

  await ctx.run();

  const before = ctx.keys.readIDs();

  ctx.data.setHook(async (call) => {
    if (call === 'removeOldSnapshots') {
      await ctx.data.removeSnapshots(['legacy-data']);
    }
  });

  ctx.stage(4, 300);

  await ctx.run();

  const keys = await ctx.keys.listSnapshots();
  const data = await other.listSnapshots();

  const pair = pickPair(keys, data, 'older-data');

  expect({ before, after: ctx.keys.readIDs(), pair }).toStrictEqual({
    before: ['legacy-keys', 'keys-1'],
    after: ['legacy-keys', 'keys-1', 'keys-2'],
    pair: {
      kind: 'picked',
      keys: expect.objectContaining({ snapshotID: 'legacy-keys' }),
      data: expect.objectContaining({ snapshotID: 'older-data' }),
    },
  });
});

test('it rotates only the keys of data removed by retention', async () => {
  const ctx = setupTest();

  ctx.stage(1, 100);
  ctx.stage(2, 200);

  await ctx.run();

  ctx.data.setHook(async (call) => {
    if (call === 'removeOldSnapshots') {
      await ctx.data.removeSnapshots(['data-1-finished']);
    }
  });

  ctx.stage(3, 300);

  await ctx.run();

  expect(ctx.keys.readIDs()).toStrictEqual(['keys-2', 'keys-3']);
});

test.each([
  ['writePaths', ['keys-1', 'keys-2', 'keys-3']],
  ['finishSnapshot', ['keys-1', 'keys-3']],
] as const)('it can fetch the earlier pair after a kill at %s', async (step, left) => {
  const ctx = setupTest();

  ctx.stage(1, 100);

  await ctx.run();

  ctx.data.setHookAt(step, 1, () => {
    throw new Error('killed');
  });

  ctx.stage(2, 200);

  await expect(ctx.run()).rejects.toThrow('killed');

  const pair = await ctx.readPair();

  expect(pair).toMatchObject({
    kind: 'picked',
    data: { snapshotID: 'data-1-finished' },
    keys: { snapshotID: 'keys-1' },
  });

  await ctx.run();

  expect(ctx.keys.readIDs()).toStrictEqual(left);
});

test('it publishes after a first set whose data reached storage in a write that failed', async () => {
  const ctx = setupTest();

  ctx.stage(1, 100);

  ctx.data.setHook((call) => {
    if (call === 'writePaths') {
      ctx.data.add({
        snapshotID: 'stray',
        paths: [],
        isUnfinished: true,
        mark: buildMockSnapshotMark(),
      });

      throw new RepositoryError('the answer was lost');
    }
  });

  await ctx.run();

  ctx.data.setHook(() => {});
  ctx.stage(2, 200);

  await ctx.run();

  expect({
    receipt: ctx.readReceipt(2),
    data: ctx.data.readMarks().map((mark) => mark?.logSeq),
  }).toStrictEqual({
    receipt: { format: 1, set: 2, outcome: 'published', publish: 2 },
    data: [200],
  });
});

test('it still refuses a mistyped key address while finished data sits beside unfinished', async () => {
  const ctx = setupTest();
  const mistyped = createTestRepository('mistyped');

  ctx.stage(1, 100);

  await ctx.run();

  ctx.data.add({
    snapshotID: 'stray',
    paths: [],
    isUnfinished: true,
    mark: buildMockSnapshotMark({ publish: 2, copyID: 'copy-9' }),
  });

  ctx.stage(2, 200);

  await runPublish(
    { data: ctx.data, keys: mistyped },
    {
      backupDir: ctx.backupDir,
      filesDir: ctx.filesDir,
      retention: { hourly: 24, daily: 7, weekly: 4, monthly: 6 },
    },
  );

  expect({ receipt: ctx.readReceipt(2), keys: mistyped.readIDs() }).toStrictEqual({
    receipt: {
      format: 1,
      set: 2,
      outcome: 'failed',
      failure: expect.stringContaining('there are no keys at the address of theirs'),
    },
    keys: [],
  });
});

test('it fails a set while storage keeps the data of one that was cut short', async () => {
  const ctx = setupTest();

  ctx.data.add({
    snapshotID: 'stray',
    paths: [],
    isUnfinished: true,
    mark: buildMockSnapshotMark(),
  });

  ctx.stage(2, 200);

  await runPublish(
    { data: { ...ctx.data, removeSnapshots: () => Promise.resolve() }, keys: ctx.keys },
    {
      backupDir: ctx.backupDir,
      filesDir: ctx.filesDir,
      retention: { hourly: 24, daily: 7, weekly: 4, monthly: 6 },
    },
  );

  expect(ctx.readReceipt(2)).toStrictEqual({
    format: 1,
    set: 2,
    outcome: 'failed',
    failure: 'the data repository kept data of a set that was cut short',
  });
});

test('it fails a set while storage keeps the bytes of the older keys, and publishes the next once they go', async () => {
  const ctx = setupTest();

  ctx.stage(1, 100);

  await ctx.run();

  ctx.stage(2, 200);

  ctx.data.setHook(async (call) => {
    if (call === 'removeOldSnapshots') {
      await ctx.data.removeSnapshots(['data-1-finished']);
    }
  });

  ctx.keys.setRefusesDeletes(true);

  await ctx.run();

  ctx.stage(3, 300);
  ctx.keys.setRefusesDeletes(false);

  await ctx.run();

  expect([ctx.readReceipt(2), ctx.readReceipt(3)]).toStrictEqual([
    {
      format: 1,
      set: 2,
      outcome: 'failed',
      failure:
        'storage still holds keys that the job removed; let the job delete from the key repository',
    },
    { format: 1, set: 3, outcome: 'published', publish: 3 },
  ]);
});

test('it publishes a set while storage keeps the bytes of older data', async () => {
  const ctx = setupTest();

  ctx.data.add({
    snapshotID: 'stray',
    paths: [],
    isUnfinished: true,
    mark: buildMockSnapshotMark(),
  });

  ctx.data.setRefusesDeletes(true);
  ctx.stage(2, 200);

  await ctx.run();

  expect(ctx.readReceipt(2)).toStrictEqual({
    format: 1,
    set: 2,
    outcome: 'published',
    publish: 2,
  });
});

test('it runs one command at a time on the key repository', async () => {
  const ctx = setupTest();
  const running = { now: 0, most: 0 };

  ctx.stage(1, 100);

  ctx.keys.setHook(async () => {
    running.now += 1;
    running.most = Math.max(running.most, running.now);

    await new Promise((resolve) => {
      setImmediate(resolve);
    });

    running.now -= 1;
  });

  await ctx.run();

  expect({ receipt: ctx.readReceipt(1), most: running.most }).toStrictEqual({
    receipt: { format: 1, set: 1, outcome: 'published', publish: 1 },
    most: 1,
  });
});

test('it fails a first set whose key repository could not be pruned', async () => {
  const ctx = setupTest();

  ctx.stage(1, 100);

  ctx.keys.setHookAt('prune', 1, () => {
    throw new RepositoryError('no answer');
  });

  await ctx.run();

  expect(ctx.readReceipt(1)).toStrictEqual({
    format: 1,
    set: 1,
    outcome: 'failed',
    failure: 'no answer',
  });
});

test('it fails a set whose data storage kept as unfinished, and keeps the older keys', async () => {
  const ctx = setupTest();

  ctx.stage(1, 100);

  await ctx.run();

  ctx.stage(2, 200);

  await runPublish(
    { data: { ...ctx.data, finishSnapshot: () => Promise.resolve() }, keys: ctx.keys },
    {
      backupDir: ctx.backupDir,
      filesDir: ctx.filesDir,
      retention: { hourly: 24, daily: 7, weekly: 4, monthly: 6 },
    },
  );

  expect({ receipt: ctx.readReceipt(2), keys: ctx.keys.readIDs() }).toStrictEqual({
    receipt: {
      format: 1,
      set: 2,
      outcome: 'failed',
      failure: 'the data repository kept the new data marked as unfinished',
    },
    keys: ['keys-1', 'keys-2'],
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

  writeStagedSet(ctx.backupDir, { set: 41, logSeq: 200 });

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

test.each(['..', 'gone'])(
  'it refuses overlapping folders even before the folder exists (%s)',
  async (path) => {
    const ctx = setupTest();

    ctx.stage(41, 200);

    const ended = await runPublish(
      { data: ctx.data, keys: ctx.keys },
      {
        backupDir: ctx.backupDir,
        filesDir: join(ctx.backupDir, path),
        retention: { hourly: 24, daily: 7, weekly: 4, monthly: 6 },
      },
    );

    expect(ended).toStrictEqual({
      kind: 'refused',
      reason: 'folders-overlap',
      detail: expect.any(String),
    });
  },
);

test('it never publishes an older set after a newer one when the live files return', async () => {
  const ctx = setupTest();

  writeStagedSet(ctx.backupDir, { set: 1, logSeq: 100 });

  ctx.stage(2, 200);

  rmSync(ctx.filesDir, { recursive: true });

  await ctx.run();

  const older = ctx.readReceipt(1);
  const newer = ctx.readReceipt(2);

  mkdirSync(ctx.filesDir);

  await ctx.run();

  const pair = await ctx.readPair();

  expect({
    older,
    newer,
    latest: pair.kind === 'picked' ? pair.data.mark.set : pair,
  }).toStrictEqual({
    older: {
      format: 1,
      set: 1,
      outcome: 'failed',
      failure: expect.stringContaining('files folder'),
    },
    newer: { format: 1, set: 2, outcome: 'published', publish: 1 },
    latest: 2,
  });
});

test.each(['missing', 'file'])(
  'it leaves a legacy set waiting when the files folder is a %s path',
  async (kind) => {
    const ctx = setupTest();

    writeStagedSet(ctx.backupDir, { set: 41, logSeq: 200 });
    rmSync(ctx.filesDir, { recursive: true });

    if (kind === 'file') {
      writeFileSync(ctx.filesDir, 'no folder');
    }

    const ended = await ctx.run();

    expect({ ended, receipt: ctx.readReceipt(41) }).toStrictEqual({
      ended: { kind: 'refused', reason: 'no-folder', detail: expect.any(String) },
      receipt: null,
    });
  },
);
