import { expect, test } from 'bun:test';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { formatSetName, parseReceipt } from '@heynixie/backup-set';
import type { Manifest } from '@heynixie/backup-set';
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
    stage: (set: number, logSeq: number, lacksFiles = false) =>
      writeStagedSet(backupDir, { set, logSeq, lacksFiles }),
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
  ['keys', 'removeSnapshots', 1],
  ['keys', 'listSnapshots', 2],
  ['keys', 'readHasLeftovers', 1],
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
      snapshotID: 'data-1-finished',
      isUnfinished: false,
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
    data: ['data-1-finished'],
    keys: ['keys-1'],
  });
});

test.each([
  { lacksFiles: true, thinned: 0 },
  { lacksFiles: false, thinned: 1 },
])(
  'it thins out the older data $thinned times when nixie staged the set with lacksFiles $lacksFiles, and removes the older keys either way',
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
      keys: ['keys-2'],
    });
  },
);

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

test('it replaces the keys with those of a store that was restored from their backup', async () => {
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
    keys: ['keys-2'],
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
      mark: {
        publish: 1,
        copyID: 'copy-9',
        logSeq: 50,
        lines: [{ lineID: 'other', fromSeq: 0 }],
      },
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

  expect(ctx.data.readIDs()).toStrictEqual(['data-1-finished']);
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

// What a withdraw leaves when it is cut short: a killed job throws a plain error, and storage a
// RepositoryError.
test.each<[left: string, failing: readonly ('data' | 'keys')[], error: Error]>([
  ['its data, by a kill', ['data'], new Error('killed')],
  ['its keys, by a kill', ['keys'], new Error('killed')],
  ['its data and its keys, by a kill', ['data', 'keys'], new Error('killed')],
  ['its data, by storage', ['data'], new RepositoryError('no answer')],
  ['its keys, by storage', ['keys'], new RepositoryError('no answer')],
  ['its data and its keys, by storage', ['data', 'keys'], new RepositoryError('no answer')],
])(
  'it takes nothing of a withdrawn first set for a backup, and clears it with the next set, when the withdraw leaves %s',
  async (_left, failing, error) => {
    const ctx = setupTest();

    ctx.stage(1, 100);

    ctx.data.setHook((call) => {
      if (call === 'writePaths') {
        ctx.writeFloor(1);
      }

      if (call === 'removeSnapshots' && failing.includes('data')) {
        throw error;
      }
    });

    ctx.keys.setHook((call) => {
      if (call === 'removeSnapshots' && failing.includes('keys')) {
        throw error;
      }
    });

    await expect(ctx.run()).rejects.toThrow(error.message);

    const cutShort = await ctx.readPair();

    ctx.data.setHook(() => {});
    ctx.keys.setHook(() => {});
    ctx.stage(2, 200);

    await ctx.run();

    expect({
      cutShort: cutShort.kind,
      receipt: ctx.readReceipt(2),
      data: ctx.data.readMarks().map((mark) => mark?.logSeq),
      keys: ctx.keys.readMarks().map((mark) => mark?.logSeq),
      pair: await ctx.readPair(),
    }).toStrictEqual({
      cutShort: 'refused',
      receipt: { format: 1, set: 2, outcome: 'published', publish: 2 },
      data: [200],
      keys: [200],
      pair: expect.objectContaining({ kind: 'picked' }),
    });
  },
);

test.each<[left: string, failing: readonly ('data' | 'keys')[], error: Error]>([
  ['its data, by a kill', ['data'], new Error('killed')],
  ['its keys, by a kill', ['keys'], new Error('killed')],
  ['its data and its keys, by a kill', ['data', 'keys'], new Error('killed')],
  ['its data, by storage', ['data'], new RepositoryError('no answer')],
  ['its keys, by storage', ['keys'], new RepositoryError('no answer')],
  ['its data and its keys, by storage', ['data', 'keys'], new RepositoryError('no answer')],
])(
  'it clears a withdrawn later set with the next one, and keeps the backup before it, when the withdraw leaves %s',
  async (_left, failing, error) => {
    const ctx = setupTest();

    ctx.stage(1, 100);

    await ctx.run();

    ctx.stage(2, 200);

    ctx.data.setHook((call) => {
      if (call === 'writePaths') {
        ctx.writeFloor(2);
      }

      if (call === 'removeSnapshots' && failing.includes('data')) {
        throw error;
      }
    });

    ctx.keys.setHook((call) => {
      if (call === 'removeSnapshots' && failing.includes('keys')) {
        throw error;
      }
    });

    await expect(ctx.run()).rejects.toThrow(error.message);

    ctx.data.setHook(() => {});
    ctx.keys.setHook(() => {});
    ctx.stage(3, 300);

    await ctx.run();

    expect({
      receipt: ctx.readReceipt(3),
      data: ctx.data.readMarks().map((mark) => mark?.logSeq),
      keys: ctx.keys.readMarks().map((mark) => mark?.logSeq),
    }).toStrictEqual({
      receipt: { format: 1, set: 3, outcome: 'published', publish: expect.any(Number) },
      data: [100, 300],
      keys: [300],
    });
  },
);

test('it fetches the backup before a withdrawn set whose data stayed behind', async () => {
  const ctx = setupTest();

  ctx.stage(1, 100);

  await ctx.run();

  ctx.stage(2, 200);

  ctx.data.setHook((call) => {
    if (call === 'writePaths') {
      ctx.writeFloor(2);
    }

    if (call === 'removeSnapshots') {
      throw new RepositoryError('no answer');
    }
  });

  await expect(ctx.run()).rejects.toThrow('no answer');

  const pair = await ctx.readPair();

  expect(pair).toMatchObject({
    kind: 'picked',
    keys: { mark: { logSeq: 100 } },
    data: { mark: { logSeq: 100 } },
  });
});

test('it publishes after a first set whose data reached storage in a write that failed', async () => {
  const ctx = setupTest();

  ctx.stage(1, 100);

  ctx.data.setHook((call) => {
    if (call === 'writePaths') {
      ctx.writeFloor(1);

      ctx.data.add({
        snapshotID: 'stray',
        paths: [],
        isUnfinished: true,
        mark: {
          publish: 1,
          copyID: 'copy-1',
          logSeq: 100,
          lines: [{ lineID: 'first', fromSeq: 0 }],
        },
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
    mark: { publish: 2, copyID: 'copy-9', logSeq: 150, lines: [{ lineID: 'first', fromSeq: 0 }] },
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
    mark: { publish: 1, copyID: 'copy-1', logSeq: 100, lines: [{ lineID: 'first', fromSeq: 0 }] },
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
    mark: { publish: 1, copyID: 'copy-1', logSeq: 100, lines: [{ lineID: 'first', fromSeq: 0 }] },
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

test('it fails the withdraw of a set while storage keeps the bytes of its keys, and each set until they go', async () => {
  const ctx = setupTest();

  ctx.stage(1, 100);
  ctx.keys.setRefusesDeletes(true);

  ctx.data.setHookAt('writePaths', 1, () => {
    ctx.writeFloor(1);
  });

  await expect(ctx.run()).rejects.toThrow('storage still holds keys that the job removed');

  ctx.stage(2, 200);

  await ctx.run();

  ctx.stage(3, 300);
  ctx.keys.setRefusesDeletes(false);

  await ctx.run();

  expect([ctx.readReceipt(1), ctx.readReceipt(2), ctx.readReceipt(3)]).toStrictEqual([
    null,
    {
      format: 1,
      set: 2,
      outcome: 'failed',
      failure:
        'storage still holds keys that the job removed; let the job delete from the key repository',
    },
    { format: 1, set: 3, outcome: 'published', publish: expect.any(Number) },
  ]);
});

test('it fails the withdraw of a set whose key snapshot storage kept', async () => {
  const ctx = setupTest();

  ctx.stage(1, 100);

  ctx.data.setHookAt('writePaths', 1, () => {
    ctx.writeFloor(1);
  });

  const running = runPublish(
    { data: ctx.data, keys: { ...ctx.keys, removeSnapshots: () => Promise.resolve() } },
    {
      backupDir: ctx.backupDir,
      filesDir: ctx.filesDir,
      retention: { hourly: 24, daily: 7, weekly: 4, monthly: 6 },
    },
  );

  await expect(running).rejects.toThrow('storage still holds keys that the job removed');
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

test('it fails a set whose data storage kept as unfinished, and still removes the older keys', async () => {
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
    keys: ['keys-2'],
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
    data: ['data-1-finished'],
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
