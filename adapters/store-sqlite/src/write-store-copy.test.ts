import { Database } from 'bun:sqlite';
import { expect, onTestFinished, test } from 'bun:test';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DemoTables } from '@heynixie/storage/test-utils';
import {
  demoOwner,
  readRejection,
  seedBlobs,
  seedCounters,
  seedEmptyTable,
} from '@heynixie/storage/test-utils';
import type { Transaction } from 'kysely';
import { restoreStoreCopy } from './restore-store-copy.ts';
import { openTestStore } from './test-utils/open-test-store.ts';
import { COPY_FILES, writeStoreCopy } from './write-store-copy.ts';

async function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'store-copy-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const encoder = new TextEncoder();

  // Opens a store on a file under the test's folder, with ways to write to it and copy it.
  const openAt = async (file: string) => {
    const store = await openTestStore(join(folder, file), {
      owners: [demoOwner],
      onCommitHookError: () => {},
    });

    onTestFinished(() => store.close());

    return {
      write: (work: (tables: Transaction<DemoTables>) => Promise<unknown>) =>
        store.withWriteTransaction((tx) => work(demoOwner.toTables(tx))),
      copy: (name: string, takenAtMs: number) =>
        writeStoreCopy(store, {
          folder: join(folder, name),
          copyID: name,
          takenAtMs,
          apart: ['demo_blobs'],
          seqFrom: { table: 'demo_counters', column: 'total' },
          lineID: `${file}-line`,
        }),
      readMark: () => store.readCopyMark(),
      readLineID: () => store.readLineID(),
    };
  };

  const original = await openAt('store.db');

  return {
    folder,
    encoder,
    openAt,
    write: original.write,
    copy: original.copy,
    readLineID: original.readLineID,

    // Reads one of the test's files by its path under the test's folder.
    readRows: (path: readonly string[], query: string) => {
      const db = new Database(join(folder, ...path), { readonly: true });

      onTestFinished(() => {
        db.close();
      });

      return db.query(query).all();
    },
    makeLegacy: (name: string) => {
      for (const file of [COPY_FILES.data, COPY_FILES.apart]) {
        const db = new Database(join(folder, name, file), { create: false, readwrite: true });

        try {
          db.run('alter table storage_copy drop column apart_rows');
        } finally {
          db.close();
        }
      }
    },
    restore: (data: string, keys: string, file = 'restored.db', putsBack = false) =>
      restoreStoreCopy({
        dataPath: join(folder, data, COPY_FILES.data),
        apartPath: join(folder, keys, COPY_FILES.apart),
        apart: ['demo_blobs'],
        storePath: join(folder, file),
        lineID: `${file}-line`,
        putsBack,
      }),
    probeRestored: (file = 'restored.db') => existsSync(join(folder, file)),

    // The permission bits of a copy's folder and of each file in it.
    readCopyModes: (name: string) => ({
      folder: (statSync(join(folder, name)).mode & 0o777).toString(8),
      data: (statSync(join(folder, name, COPY_FILES.data)).mode & 0o777).toString(8),
      apart: (statSync(join(folder, name, COPY_FILES.apart)).mode & 0o777).toString(8),
    }),

    // A folder with a copy's two file names, each a SQLite file that no copy wrote.
    writeBareCopy: (name: string) => {
      mkdirSync(join(folder, name));

      for (const file of [COPY_FILES.data, COPY_FILES.apart]) {
        const db = new Database(join(folder, name, file), { create: true });

        db.run('create table demo_blobs (id text primary key, body blob)');
        db.close();
      }
    },

    // A folder with a copy's two file names, each a text file.
    writeTextCopy: (name: string) => {
      mkdirSync(join(folder, name));

      for (const file of [COPY_FILES.data, COPY_FILES.apart]) {
        writeFileSync(join(folder, name, file), 'a shopping list, not a store');
      }
    },
  };
}

test('#writeStoreCopy keeps the rows kept apart out of the data file, in the second file', async () => {
  const ctx = await setupTest();

  await ctx.write((tables) =>
    seedBlobs(tables, { id: 'gate', body: ctx.encoder.encode('the gate code') }),
  );

  await ctx.write((tables) => seedCounters(tables, { id: 'log', total: 1 }));
  await ctx.copy('copy', 10_000);

  const data = ctx.readRows(['copy', COPY_FILES.data], 'select id from demo_blobs');
  const apart = ctx.readRows(['copy', COPY_FILES.apart], 'select id from demo_blobs');
  const mark = ctx.readRows(['copy', COPY_FILES.data], 'select * from storage_copy');

  expect({ data, apart, mark }).toStrictEqual({
    data: [],
    apart: [{ id: 'gate' }],
    mark: [
      {
        copy_id: 'copy',
        taken_at_ms: 10_000,
        seq: 1,
        lines: '[{"lineID":"store.db-line","fromSeq":0}]',
        apart_rows: 1,
      },
    ],
  });
});

test('#writeStoreCopy lets only the store user open the copy under a umask that lets others read', async () => {
  const ctx = await setupTest();

  const umask = process.umask(0o022);

  onTestFinished(() => {
    process.umask(umask);
  });

  await ctx.copy('copy', 10_000);

  expect(ctx.readCopyModes('copy')).toStrictEqual({ folder: '700', data: '600', apart: '600' });
});

test.each(['neither', 'before', 'after'])(
  '#restoreStoreCopy refuses different copy IDs at the same time and seq with %s legacy',
  async (legacy) => {
    const ctx = await setupTest();

    await ctx.copy('before', 10_000);
    await ctx.copy('after', 10_000);

    if (legacy !== 'neither') {
      ctx.makeLegacy(legacy);
    }

    const restored = await ctx.restore('before', 'after');

    expect(restored).toStrictEqual({ kind: 'refused', reason: 'no-mark' });
    expect(ctx.probeRestored()).toBe(false);
  },
);

test('#restoreStoreCopy joins legacy data with newer keys, and what they no longer hold stays gone', async () => {
  const ctx = await setupTest();

  await ctx.write((tables) =>
    seedBlobs(tables, { id: 'gate', body: ctx.encoder.encode('the gate code') }),
  );

  await ctx.write((tables) => seedCounters(tables, { id: 'log', total: 1 }));
  await ctx.copy('before', 10_000);
  await ctx.write((tables) => seedEmptyTable(tables, 'demo_blobs'));
  await ctx.write((tables) => seedBlobs(tables, { id: 'seed', body: ctx.encoder.encode('buy') }));
  await ctx.write((tables) => seedCounters(tables, { id: 'log', total: 2 }));
  await ctx.copy('after', 20_000);

  ctx.makeLegacy('before');
  ctx.makeLegacy('after');

  const restored = await ctx.restore('before', 'after');

  expect(restored).toStrictEqual({ kind: 'joined', isCopy: true });

  expect(ctx.readRows(['restored.db'], 'select id from demo_blobs')).toStrictEqual([
    { id: 'seed' },
  ]);
});

test.each([
  { name: 'the file it builds', file: 'restored.db.partial' },
  { name: 'the store', file: 'restored.db' },
])(
  '#restoreStoreCopy brings back no key that a write-ahead log left beside $name holds',
  async (row) => {
    const ctx = await setupTest();

    await ctx.write((tables) => seedCounters(tables, { id: 'log', total: 1 }));
    await ctx.copy('before', 10_000);
    await ctx.write((tables) => seedBlobs(tables, { id: 'seed', body: ctx.encoder.encode('buy') }));
    await ctx.write((tables) => seedCounters(tables, { id: 'log', total: 2 }));
    await ctx.copy('after', 20_000);

    // A restore cut while the file was open leaves its log, which holds a key forgotten since.
    const cut = join(ctx.folder, 'cut.db');

    copyFileSync(join(ctx.folder, 'before', COPY_FILES.data), cut);

    const opened = await openTestStore(cut, { owners: [demoOwner], onCommitHookError: () => {} });

    await opened.withWriteTransaction((tx) =>
      seedBlobs(demoOwner.toTables(tx), { id: 'gate', body: ctx.encoder.encode('the gate code') }),
    );

    for (const suffix of ['-wal', '-shm']) {
      copyFileSync(`${cut}${suffix}`, join(ctx.folder, `${row.file}${suffix}`));
    }

    await opened.close();

    ctx.makeLegacy('before');
    ctx.makeLegacy('after');

    const restored = await ctx.restore('before', 'after');

    expect(restored).toStrictEqual({ kind: 'joined', isCopy: true });

    expect(ctx.readRows(['restored.db'], 'select id from demo_blobs')).toStrictEqual([
      { id: 'seed' },
    ]);
  },
);

test('#restoreStoreCopy orders legacy copies by the seq, when the clock went backwards between them', async () => {
  const ctx = await setupTest();

  await ctx.write((tables) => seedCounters(tables, { id: 'log', total: 1 }));
  await ctx.copy('before', 10_000);
  await ctx.write((tables) => seedCounters(tables, { id: 'log', total: 2 }));
  await ctx.copy('after', 5000);

  ctx.makeLegacy('before');
  ctx.makeLegacy('after');

  const restored = await ctx.restore('before', 'after');

  expect(restored).toStrictEqual({ kind: 'joined', isCopy: true });
});

test('#restoreStoreCopy refuses keys older than the data, and leaves no store', async () => {
  const ctx = await setupTest();

  await ctx.write((tables) => seedCounters(tables, { id: 'log', total: 1 }));
  await ctx.copy('before', 10_000);
  await ctx.write((tables) => seedCounters(tables, { id: 'log', total: 2 }));
  await ctx.copy('after', 5000);

  const restored = await ctx.restore('after', 'before');

  expect(restored).toStrictEqual({ kind: 'refused', reason: 'apart-older' });
  expect(ctx.probeRestored()).toBe(false);
});

test.each([
  { data: 'bare', keys: 'copy' },
  { data: 'copy', keys: 'bare' },
  { data: 'text', keys: 'copy' },
  { data: 'copy', keys: 'text' },
])(
  '#restoreStoreCopy refuses data from $data and keys from $keys as carrying no copy mark, and leaves no store',
  async (row) => {
    const ctx = await setupTest();

    await ctx.write((tables) => seedCounters(tables, { id: 'log', total: 1 }));
    await ctx.copy('copy', 10_000);

    ctx.writeBareCopy('bare');
    ctx.writeTextCopy('text');

    const restored = await ctx.restore(row.data, row.keys);

    expect({
      restored,
      isRestored: ctx.probeRestored(),
      isPartial: ctx.probeRestored('restored.db.partial'),
    }).toStrictEqual({
      restored: { kind: 'refused', reason: 'no-mark' },
      isRestored: false,
      isPartial: false,
    });
  },
);

test('#restoreStoreCopy refuses to replace a store that exists', async () => {
  const ctx = await setupTest();

  await ctx.write((tables) => seedCounters(tables, { id: 'log', total: 1 }));
  await ctx.copy('copy', 10_000);
  await ctx.restore('copy', 'copy');

  const again = await ctx.restore('copy', 'copy');

  expect(again).toStrictEqual({ kind: 'refused', reason: 'store-exists' });
});

test('#restoreStoreCopy refuses keys from before an earlier restore, joined with data from the restored store', async () => {
  const ctx = await setupTest();

  await ctx.write((tables) =>
    seedBlobs(tables, { id: 'gate', body: ctx.encoder.encode('the gate code') }),
  );

  await ctx.write((tables) => seedCounters(tables, { id: 'log', total: 1 }));
  await ctx.copy('first', 10_000);
  await ctx.restore('first', 'first', 'second.db');

  // The restored store forgets the gate code, while the store it came from keeps it.
  const second = await ctx.openAt('second.db');

  await second.write((tables) => seedEmptyTable(tables, 'demo_blobs'));
  await second.write((tables) => seedCounters(tables, { id: 'log', total: 2 }));
  await second.copy('second-copy', 20_000);
  await ctx.write((tables) => seedCounters(tables, { id: 'log', total: 3 }));
  await ctx.copy('first-later', 30_000);

  const restored = await ctx.restore('second-copy', 'first-later');

  expect(restored).toStrictEqual({ kind: 'refused', reason: 'apart-other-line' });
  expect(ctx.probeRestored()).toBe(false);
});

test('#restoreStoreCopy refuses data from the old store after the copy, joined with later keys from the restored store', async () => {
  const ctx = await setupTest();

  await ctx.write((tables) => seedCounters(tables, { id: 'log', total: 1 }));
  await ctx.copy('first', 10_000);
  await ctx.restore('first', 'first', 'second.db');

  // The old store keeps a note the restored store never had a key for.
  await ctx.write((tables) => seedBlobs(tables, { id: 'plan', body: ctx.encoder.encode('plan') }));
  await ctx.write((tables) => seedCounters(tables, { id: 'log', total: 2 }));
  await ctx.copy('first-later', 20_000);

  const second = await ctx.openAt('second.db');

  await second.write((tables) => seedCounters(tables, { id: 'log', total: 3 }));
  await second.copy('second-copy', 30_000);

  const restored = await ctx.restore('first-later', 'second-copy');

  expect(restored).toStrictEqual({ kind: 'refused', reason: 'apart-other-line' });
  expect(ctx.probeRestored()).toBe(false);
});

test('#restoreStoreCopy refuses data from one of two restores that started at the same seq, joined with later keys from the other', async () => {
  const ctx = await setupTest();

  await ctx.write((tables) => seedCounters(tables, { id: 'log', total: 1 }));
  await ctx.copy('first', 10_000);
  await ctx.restore('first', 'first', 'second.db');

  const second = await ctx.openAt('second.db');

  // Nothing was written since the restore, so a restore of this copy starts its line at the same seq.
  await second.copy('second-idle', 20_000);
  await second.write((tables) => seedCounters(tables, { id: 'log', total: 2 }));
  await second.copy('second-later', 30_000);
  await ctx.restore('second-idle', 'second-idle', 'third.db');

  const third = await ctx.openAt('third.db');

  await third.write((tables) => seedCounters(tables, { id: 'log', total: 3 }));
  await third.copy('third-copy', 40_000);

  const restored = await ctx.restore('second-later', 'third-copy');

  expect(restored).toStrictEqual({ kind: 'refused', reason: 'apart-other-line' });
});

test('#restoreStoreCopy joins legacy data from a restored store with its newest keys, and what it forgot stays gone', async () => {
  const ctx = await setupTest();

  await ctx.write((tables) =>
    seedBlobs(tables, { id: 'gate', body: ctx.encoder.encode('the gate code') }),
  );

  await ctx.write((tables) => seedCounters(tables, { id: 'log', total: 1 }));
  await ctx.copy('first', 10_000);
  await ctx.restore('first', 'first', 'second.db');

  const second = await ctx.openAt('second.db');

  await second.write((tables) => seedCounters(tables, { id: 'log', total: 2 }));
  await second.copy('second-copy', 20_000);
  await second.write((tables) => seedEmptyTable(tables, 'demo_blobs'));
  await second.write((tables) => seedCounters(tables, { id: 'log', total: 3 }));
  await second.copy('second-later', 30_000);

  ctx.makeLegacy('second-copy');
  ctx.makeLegacy('second-later');

  const restored = await ctx.restore('second-copy', 'second-later');

  expect(restored).toStrictEqual({ kind: 'joined', isCopy: true });
  expect(ctx.readRows(['restored.db'], 'select id from demo_blobs')).toStrictEqual([]);
});

test('#restoreStoreCopy starts the restored store on a new line at the seq after the copy', async () => {
  const ctx = await setupTest();

  await ctx.write((tables) => seedCounters(tables, { id: 'log', total: 4 }));
  await ctx.copy('copy', 10_000);
  await ctx.restore('copy', 'copy');

  expect(
    ctx.readRows(['restored.db'], 'select line_id, from_seq from storage_lines order by from_seq'),
  ).toStrictEqual([
    { line_id: 'store.db-line', from_seq: 0 },
    { line_id: 'restored.db-line', from_seq: 5 },
  ]);
});

test('#restoreStoreCopy puts a copy back as no copy when its store wrote nothing since', async () => {
  const ctx = await setupTest();

  await ctx.write((tables) => seedCounters(tables, { id: 'log', total: 1 }));
  await ctx.copy('before', 10_000);

  const joined = await ctx.restore('before', 'before', 'restored.db', true);
  const restored = await ctx.openAt('restored.db');

  expect({ joined, mark: await restored.readMark() }).toStrictEqual({
    joined: { kind: 'joined', isCopy: false },
    mark: null,
  });
});

test('#restoreStoreCopy keeps a legacy restore held when its store wrote more since', async () => {
  const ctx = await setupTest();

  await ctx.write((tables) => seedCounters(tables, { id: 'log', total: 1 }));
  await ctx.copy('before', 10_000);
  await ctx.write((tables) => seedCounters(tables, { id: 'log', total: 2 }));
  await ctx.copy('now', 20_000);

  ctx.makeLegacy('before');
  ctx.makeLegacy('now');

  const joined = await ctx.restore('before', 'now', 'restored.db', true);
  const restored = await ctx.openAt('restored.db');

  expect({ joined, mark: await restored.readMark() }).toStrictEqual({
    joined: { kind: 'joined', isCopy: true },
    mark: {
      copyID: 'before',
      takenAtMs: 10_000,
      seq: 1,
      lines: [{ lineID: 'store.db-line', fromSeq: 0 }],
    },
  });
});

test('#restoreStoreCopy brings back the mark that the copied store still carried', async () => {
  const ctx = await setupTest();

  await ctx.write((tables) => seedCounters(tables, { id: 'log', total: 1 }));
  await ctx.copy('first', 10_000);
  await ctx.restore('first', 'first', 'second.db');

  const second = await ctx.openAt('second.db');

  await second.copy('before', 20_000);

  const joined = await ctx.restore('before', 'before', 'restored.db', true);
  const restored = await ctx.openAt('restored.db');

  expect({ joined, mark: await restored.readMark() }).toStrictEqual({
    joined: { kind: 'joined', isCopy: true },
    mark: {
      copyID: 'first',
      takenAtMs: 10_000,
      seq: 1,
      lines: [{ lineID: 'store.db-line', fromSeq: 0 }],
    },
  });
});

test('#readLineID reads no line from a store that was never copied', async () => {
  const ctx = await setupTest();
  const lineID = await ctx.readLineID();

  expect(lineID).toBeNull();
});

test('#readLineID reads the line a copy gave the store', async () => {
  const ctx = await setupTest();

  await ctx.copy('copy', 10_000);

  const lineID = await ctx.readLineID();

  expect(lineID).toBe('store.db-line');
});

test('#readLineID reads the line a restore started, not the line of the store it came from', async () => {
  const ctx = await setupTest();

  await ctx.write((tables) => seedCounters(tables, { id: 'log', total: 4 }));
  await ctx.copy('copy', 10_000);
  await ctx.restore('copy', 'copy');

  const restored = await ctx.openAt('restored.db');
  const lineID = await restored.readLineID();

  expect(lineID).toBe('restored.db-line');
});

test('#readLineID reads the later of two restores that start at the same seq', async () => {
  const ctx = await setupTest();

  await ctx.write((tables) => seedCounters(tables, { id: 'log', total: 4 }));
  await ctx.copy('copy', 10_000);
  await ctx.restore('copy', 'copy');

  const restored = await ctx.openAt('restored.db');

  await restored.copy('second-copy', 20_000);
  await ctx.restore('second-copy', 'second-copy', 'restored-again.db');

  const again = await ctx.openAt('restored-again.db');
  const lineID = await again.readLineID();

  expect(lineID).toBe('restored-again.db-line');
});

test.each([
  {
    name: 'a line with no ID',
    damage: `update storage_copy set lines = '[{"fromSeq":0},{"lineID":"kept","fromSeq":5}]'`,
  },
  { name: 'no mark row', damage: 'delete from storage_copy' },
])('#readCopyMark refuses a restored store whose mark holds $name', async (row) => {
  const ctx = await setupTest();

  await ctx.write((tables) => seedCounters(tables, { id: 'log', total: 4 }));
  await ctx.copy('copy', 10_000);
  await ctx.restore('copy', 'copy');

  const damaged = new Database(join(ctx.folder, 'restored.db'));

  damaged.run(row.damage);
  damaged.close();

  const restored = await ctx.openAt('restored.db');
  const refusal = await readRejection(restored.readMark());

  expect(refusal).toMatchObject({
    message: expect.stringContaining('the copy mark is damaged'),
  });
});
