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
import { demoOwner, readRejection, seedBlobs } from '@heynixie/storage/test-utils';
import type { Transaction } from 'kysely';
import { restoreStoreCopy } from './restore-store-copy.ts';
import { openLockHolder } from './test-utils/open-lock-holder.ts';
import { openTestStore } from './test-utils/open-test-store.ts';
import { seedLostCopyMark } from './test-utils/seed-lost-copy-mark.ts';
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
        }),
      readMark: () => store.readCopyMark(),
    };
  };

  const original = await openAt('store.db');

  return {
    folder,
    encoder,
    openAt,
    write: original.write,
    copy: original.copy,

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
          db.run('alter table storage_copy add column seq integer not null default 1');

          db.run(
            'alter table storage_copy add column lines text not null default \'[{"lineID":"line-1","fromSeq":0}]\'',
          );
        } finally {
          db.close();
        }
      }
    },
    restore: (data: string, keys: string, file = 'restored.db') =>
      restoreStoreCopy({
        dataPath: join(folder, data, COPY_FILES.data),
        apartPath: join(folder, keys, COPY_FILES.apart),
        apart: ['demo_blobs'],
        storePath: join(folder, file),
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
        apart_rows: 1,
      },
    ],
  });
});

test('#writeStoreCopy copies the store while another program locks its writes', async () => {
  const ctx = await setupTest();

  await ctx.write((tables) => seedBlobs(tables, { id: 'seed', body: ctx.encoder.encode('buy') }));

  onTestFinished(openLockHolder(join(ctx.folder, 'store.db'), 'writes').close);

  await ctx.copy('copy', 10_000);

  expect(ctx.readRows(['copy', COPY_FILES.apart], 'select id from demo_blobs')).toStrictEqual([
    { id: 'seed' },
  ]);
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
  '#restoreStoreCopy refuses different copy IDs at the same time with %s legacy',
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

test.each([
  { name: 'the file it builds', file: 'restored.db.partial' },
  { name: 'the store', file: 'restored.db' },
])(
  '#restoreStoreCopy brings back no key that a write-ahead log left beside $name holds',
  async (row) => {
    const ctx = await setupTest();

    await ctx.write((tables) => seedBlobs(tables, { id: 'seed', body: ctx.encoder.encode('buy') }));
    await ctx.copy('before', 10_000);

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

    const restored = await ctx.restore('before', 'before');

    expect(restored).toStrictEqual({ kind: 'joined' });

    expect(ctx.readRows(['restored.db'], 'select id from demo_blobs')).toStrictEqual([
      { id: 'seed' },
    ]);
  },
);

test.each([
  { data: 'bare', keys: 'copy' },
  { data: 'copy', keys: 'bare' },
  { data: 'text', keys: 'copy' },
  { data: 'copy', keys: 'text' },
])(
  '#restoreStoreCopy refuses data from $data and keys from $keys as carrying no copy mark, and leaves no store',
  async (row) => {
    const ctx = await setupTest();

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

  await ctx.copy('copy', 10_000);
  await ctx.restore('copy', 'copy');

  const again = await ctx.restore('copy', 'copy');

  expect(again).toStrictEqual({ kind: 'refused', reason: 'store-exists' });
});

test('#readCopyMark refuses a restored store whose mark holds no row', async () => {
  const ctx = await setupTest();

  await ctx.copy('copy', 10_000);
  await ctx.restore('copy', 'copy');

  seedLostCopyMark(join(ctx.folder, 'restored.db'));

  const restored = await ctx.openAt('restored.db');
  const refusal = await readRejection(restored.readMark());

  expect(refusal).toMatchObject({
    message: expect.stringContaining('the copy mark is damaged'),
  });
});
