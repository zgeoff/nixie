import { expect, test } from 'bun:test';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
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
  ['keys', 'open', 1],
  ['data', 'open', 1],
  ['keys', 'writeFile', 1],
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

    const seen = { calls: 0 };

    // nixie puts the floor over the set that waits, then stages one without the forgotten keys.
    ctx[name].setHook((made) => {
      seen.calls += made === call ? 1 : 0;

      if (made === call && seen.calls === nth) {
        ctx.writeFloor(41);
        ctx.stage(42, 300);
      }
    });

    await ctx.run();
    await ctx.run();

    const pair = await ctx.readPair();

    expect({ hits: seen.calls >= nth, keys: ctx.keys.readMarks(), pair }).toMatchObject({
      hits: true,
      keys: [{ logSeq: 300 }],
      pair: { kind: 'picked', keys: { mark: { logSeq: 300 } }, data: { mark: { logSeq: 300 } } },
    });

    expect(ctx.readReceipt(42)).toMatchObject({ outcome: 'published' });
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

    ctx.data.add({ snapshotID: 'older-data', mark: { ...mark, publish: inData } });
    ctx.keys.add({ snapshotID: 'older-keys', mark: { ...mark, publish: inKeys } });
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
