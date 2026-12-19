import { Database } from 'bun:sqlite';
import { expect, onTestFinished, test } from 'bun:test';
import { copyFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DemoTables } from '@heynixie/storage/test-utils';
import { demoOwner, seedBlobs, seedCounters, seedEmptyTable } from '@heynixie/storage/test-utils';
import type { Transaction } from 'kysely';
import { restoreStoreCopy } from './restore-store-copy.ts';
import { openTestStore } from './test-utils/open-test-store.ts';
import { COPY_FILES, writeStoreCopy } from './write-store-copy.ts';

async function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'store-copy-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const store = await openTestStore(join(folder, 'store.db'), {
    owners: [demoOwner],
    onCommitHookError: () => {},
  });

  const encoder = new TextEncoder();

  return {
    folder,
    encoder,
    write: (work: (tables: Transaction<DemoTables>) => Promise<unknown>) =>
      store.withWriteTransaction((tx) => work(demoOwner.toTables(tx))),

    // Reads one of the test's files by its path under the test's folder.
    readRows: (path: readonly string[], query: string) => {
      const db = new Database(join(folder, ...path), { readonly: true });

      onTestFinished(() => {
        db.close();
      });

      return db.query(query).all();
    },
    copy: (name: string, takenAtMs: number) =>
      writeStoreCopy(store, {
        folder: join(folder, name),
        copyID: name,
        takenAtMs,
        apart: ['demo_blobs'],
        seqFrom: { table: 'demo_counters', column: 'total' },
      }),
    restore: (data: string, keys: string) =>
      restoreStoreCopy({
        dataPath: join(folder, data, COPY_FILES.data),
        apartPath: join(folder, keys, COPY_FILES.apart),
        apart: ['demo_blobs'],
        storePath: join(folder, 'restored.db'),
      }),
    probeRestored: () => existsSync(join(folder, 'restored.db')),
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
    mark: [{ copy_id: 'copy', taken_at_ms: 10_000, seq: 1 }],
  });
});

test('#restoreStoreCopy joins old data with newer keys, and what they no longer hold stays gone', async () => {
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

  const restored = await ctx.restore('before', 'after');

  expect(restored).toStrictEqual({ kind: 'joined' });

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

    const restored = await ctx.restore('before', 'after');

    expect(restored).toStrictEqual({ kind: 'joined' });

    expect(ctx.readRows(['restored.db'], 'select id from demo_blobs')).toStrictEqual([
      { id: 'seed' },
    ]);
  },
);

test('#restoreStoreCopy orders copies by the seq, when the clock went backwards between them', async () => {
  const ctx = await setupTest();

  await ctx.write((tables) => seedCounters(tables, { id: 'log', total: 1 }));
  await ctx.copy('before', 10_000);
  await ctx.write((tables) => seedCounters(tables, { id: 'log', total: 2 }));
  await ctx.copy('after', 5000);

  const restored = await ctx.restore('before', 'after');

  expect(restored).toStrictEqual({ kind: 'joined' });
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

test('#restoreStoreCopy refuses to replace a store that exists', async () => {
  const ctx = await setupTest();

  await ctx.write((tables) => seedCounters(tables, { id: 'log', total: 1 }));
  await ctx.copy('copy', 10_000);
  await ctx.restore('copy', 'copy');

  const again = await ctx.restore('copy', 'copy');

  expect(again).toStrictEqual({ kind: 'refused', reason: 'store-exists' });
});
