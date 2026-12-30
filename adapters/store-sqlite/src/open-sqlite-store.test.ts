import { Database } from 'bun:sqlite';
import { expect, onTestFinished, test } from 'bun:test';
import {
  existsSync,
  linkSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NestedTransactionError } from '@heynixie/storage';
import {
  commitScopeCases,
  demoOwner,
  migrationRunnerCases,
  readRejection,
  seedBlobs,
  seedEmptyTable,
  seedItems,
  seedItemsOrRollBack,
  storeContractCases,
} from '@heynixie/storage/test-utils';
import { toSettledResult } from '@zgeoff/std';
import { sql } from 'kysely';
import invariant from 'tiny-invariant';
import type { SqliteStore } from './open-reported-store.ts';
import { openSqliteStore } from './open-sqlite-store.ts';
import { openBusyReader } from './test-utils/open-busy-reader.ts';
import { openLockHolder } from './test-utils/open-lock-holder.ts';
import { openTestStore } from './test-utils/open-test-store.ts';
import { recordWorkers } from './test-utils/record-workers.ts';

test.each([...storeContractCases, ...commitScopeCases, ...migrationRunnerCases])(
  '#openSqliteStore $name',
  (storeCase) => {
    const ctx = setupTest();

    return storeCase.run((setup) => openTestStore(ctx.path, setup));
  },
);

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'store-sqlite-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const path = join(folder, 'store.db');

  const open = async (target = path) => {
    const opened = await openSqliteStore(target, { log: () => {} });

    if (opened.kind === 'opened') {
      onTestFinished(() => opened.store.close());
    }

    return opened;
  };

  const openStore = (target = path) =>
    openTestStore(target, { owners: [demoOwner], onCommitHookError: () => {} });

  return {
    folder,
    path,
    open,
    openStore,

    // A plain read-only connection with no store, such as an operator would open.
    openReader: () => {
      const reader = new Database(path, { readonly: true });

      onTestFinished(() => {
        reader.close();
      });

      return reader;
    },
  };
}

test('it keeps a committed row across a close and a reopen', async () => {
  const ctx = setupTest();

  const first = await ctx.openStore();

  await first.withWriteTransaction(async (tx) => {
    await seedItems(demoOwner.toTables(tx), { id: 'item-1', label: 'kettle' });
  });

  await first.close();

  const second = await ctx.openStore();

  const items = await second.withReadTransaction((tx) =>
    demoOwner.toTables(tx).selectFrom('demo_items').selectAll().execute(),
  );

  expect(items).toStrictEqual([{ id: 'item-1', label: 'kettle' }]);
});

test('it returns locked for a second open in the same process', async () => {
  const ctx = setupTest();

  await ctx.openStore();

  const actual = await ctx.open();

  expect(actual).toStrictEqual({ kind: 'locked', path: ctx.path });
});

test('it opens the store again after the first holder closes it', async () => {
  const ctx = setupTest();

  const first = await ctx.openStore();

  await first.close();

  const actual2 = await ctx.open();

  expect(actual2).toMatchObject({ kind: 'opened' });
});

test('it returns locked while another program locks the store, and opens it once that has ended', async () => {
  const ctx = setupTest();

  const first = await ctx.openStore();

  await first.close();

  const holder = openLockHolder(ctx.path, 'whole-store');

  const whileLocked = await openSqliteStore(ctx.path, { log: () => {}, busyTimeoutMs: 20 });

  holder.close();

  const after = await ctx.open();

  expect({ whileLocked, after: after.kind }).toStrictEqual({
    whileLocked: { kind: 'locked', path: ctx.path },
    after: 'opened',
  });
});

test('it returns unreadable and damaged for a file that is not a database', async () => {
  const ctx = setupTest();

  writeFileSync(ctx.path, 'these bytes are not a database file, only plain text that fills a page');

  const actual3 = await ctx.open();

  expect(actual3).toStrictEqual({
    kind: 'unreadable',
    path: ctx.path,
    reason: expect.any(String),
    isDamaged: true,
  });
});

test('it opens the store once an unreadable open has released the lock', async () => {
  const ctx = setupTest();

  writeFileSync(ctx.path, 'these bytes are not a database file, only plain text that fills a page');

  await ctx.open();

  rmSync(ctx.path);

  const actual4 = await ctx.open();

  expect(actual4).toMatchObject({ kind: 'opened' });
});

test.each([':memory:', '', 'file:demo.db?mode=memory'])(
  'it returns unreadable for the path "%s", which is no plain file',
  async (path) => {
    const ctx = setupTest();

    const actual5 = await ctx.open(path);

    expect(actual5).toStrictEqual({
      kind: 'unreadable',
      path,
      reason: expect.any(String),
    });
  },
);

test('it returns unreadable for a path in a folder that does not exist', async () => {
  const ctx = setupTest();
  const path = join(ctx.path, 'missing', 'store.db');

  const actual = await ctx.open(path);

  expect(actual).toStrictEqual({
    kind: 'unreadable',
    path,
    reason: expect.any(String),
  });
});

test('it leaves the file in WAL mode with secure delete, a full sync and foreign keys on', async () => {
  const ctx = setupTest();

  const store = await ctx.openStore();

  const pragmas = await store.withReadTransaction(async (tx) => {
    const tables = demoOwner.toTables(tx);

    const journal = await sql`pragma journal_mode`.execute(tables);
    const secureDelete = await sql`pragma secure_delete`.execute(tables);
    const synchronous = await sql`pragma synchronous`.execute(tables);
    const foreignKeys = await sql`pragma foreign_keys`.execute(tables);

    return {
      journal: journal.rows,
      secureDelete: secureDelete.rows,
      synchronous: synchronous.rows,
      foreignKeys: foreignKeys.rows,
    };
  });

  expect(pragmas).toStrictEqual({
    journal: [{ journal_mode: 'wal' }],
    secureDelete: [{ secure_delete: 1 }],
    synchronous: [{ synchronous: 2 }],
    foreignKeys: [{ foreign_keys: 1 }],
  });
});

test('it hides an open transaction from a reader until it commits', async () => {
  const ctx = setupTest();

  const store = await ctx.openStore();

  const reader = ctx.openReader();

  const seenDuring = await store.withWriteTransaction(async (tx) => {
    await seedItems(demoOwner.toTables(tx), { id: 'item-1', label: null });

    return reader.query('SELECT id FROM demo_items').all();
  });

  expect({
    during: seenDuring,
    after: reader.query('SELECT id FROM demo_items').all(),
  }).toStrictEqual({
    during: [],
    after: [{ id: 'item-1' }],
  });
});

test('it throws and keeps no write when a statement makes the engine roll back the transaction', async () => {
  const ctx = setupTest();

  const store = await ctx.openStore();

  await store.withWriteTransaction(async (tx) => {
    await seedItems(demoOwner.toTables(tx), { id: 'existing', label: null });
  });

  const writing = store.withWriteTransaction(async (tx) => {
    const tables = demoOwner.toTables(tx);

    await seedItems(tables, { id: 'before', label: null });

    await Promise.allSettled([seedItemsOrRollBack(tables, { id: 'existing', label: null })]);

    await seedItems(tables, { id: 'after', label: null });
  });

  await Promise.allSettled([writing]);

  expect(ctx.openReader().query('SELECT id FROM demo_items ORDER BY id').all()).toStrictEqual([
    { id: 'existing' },
  ]);
});

test('it throws when work swallows an engine rollback and returns normally', async () => {
  const ctx = setupTest();

  const store = await ctx.openStore();

  const writing = store.withWriteTransaction(async (tx) => {
    const tables = demoOwner.toTables(tx);

    await seedItems(tables, { id: 'item-1', label: null });

    await Promise.allSettled([seedItemsOrRollBack(tables, { id: 'item-1', label: null })]);

    return 'returned';
  });

  const refusal = await readRejection(writing);

  expect(refusal).toMatchObject({
    message: expect.stringContaining('SQLite rolled the transaction back after an earlier error'),
  });
});

test('it refuses scrub while a reader holds the write-ahead log', async () => {
  const ctx = setupTest();

  const store = await ctx.openStore();

  await store.withWriteTransaction(async (tx) => {
    await seedItems(demoOwner.toTables(tx), { id: 'item-1', label: null });
  });

  const reader = openBusyReader(ctx.path);

  onTestFinished(() => {
    reader.release();
  });

  await store.withWriteTransaction(async (tx) => {
    await seedEmptyTable(demoOwner.toTables(tx), 'demo_items');
  });

  const refusal = await readRejection(store.scrub());

  expect(refusal).toMatchObject({
    message: expect.stringContaining('a reader kept the write-ahead log from being cleared'),
  });
});

test.each([
  { title: 'scrubs', end: (store: SqliteStore) => store.scrub() },
  { title: 'closes', end: (store: SqliteStore) => store.close() },
])('it $title only once its read of the whole store has ended', async (row) => {
  const ctx = setupTest();
  const ends: string[] = [];

  const store = await ctx.openStore();

  const recordEnd = async (work: Promise<unknown>, name: string) => {
    await work;

    ends.push(name);
  };

  const reading = recordEnd(store.readDamage(), 'read');
  const ending = recordEnd(row.end(store), 'ended');

  await Promise.all([reading, ending]);

  expect(ends).toStrictEqual(['read', 'ended']);
});

test('it reads no closed store for damage', async () => {
  const ctx = setupTest();

  const store = await ctx.openStore();

  await store.close();

  const refusal = await readRejection(store.readDamage());

  expect(refusal).toMatchObject({ message: 'the store is closed' });
});

test('it leaves no deleted value in the database or its log after scrub', async () => {
  const ctx = setupTest();

  const store = await ctx.openStore();

  const marker = 'erase-me-7f3a9c41d2b84e60';

  await store.withWriteTransaction(async (tx) => {
    await seedBlobs(demoOwner.toTables(tx), {
      id: 'key-1',
      body: new TextEncoder().encode(marker),
    });
  });

  await store.withWriteTransaction(async (tx) => {
    await seedEmptyTable(demoOwner.toTables(tx), 'demo_blobs');
  });

  await store.scrub();

  const files = [ctx.path, `${ctx.path}-wal`].filter((file) => existsSync(file));

  expect(files.filter((file) => readFileSync(file).includes(marker))).toStrictEqual([]);
});

test('it leaves no deleted value on disk when a scrub that a reader blocked runs again after the reader ends', async () => {
  const ctx = setupTest();

  const store = await ctx.openStore();

  const marker = 'erase-me-2c81f5d07ab94e36';

  await store.withWriteTransaction(async (tx) => {
    await seedBlobs(demoOwner.toTables(tx), {
      id: 'key-1',
      body: new TextEncoder().encode(marker),
    });
  });

  const reader = openBusyReader(ctx.path);

  onTestFinished(() => {
    reader.release();
  });

  await store.withWriteTransaction(async (tx) => {
    await seedEmptyTable(demoOwner.toTables(tx), 'demo_blobs');
  });

  await readRejection(store.scrub());

  const readHolders = () =>
    [ctx.path, `${ctx.path}-wal`].filter(
      (file) => existsSync(file) && readFileSync(file).includes(marker),
    );

  invariant(readHolders().length > 0, 'the blocked scrub cleared the deleted value');

  reader.release();

  await store.scrub();

  expect(readHolders()).toStrictEqual([]);
});

test('it returns locked for a second open through a symlink to the store file', async () => {
  const ctx = setupTest();

  await ctx.openStore();

  const link = join(ctx.folder, 'link.db');

  symlinkSync(ctx.path, link);

  const actual = await ctx.open(link);

  expect(actual).toStrictEqual({ kind: 'locked', path: link });
});

test('it returns locked for an open by the real path while a symlink holds the store', async () => {
  const ctx = setupTest();

  const first = await ctx.openStore();

  await first.close();

  const link = join(ctx.folder, 'link.db');

  symlinkSync(ctx.path, link);

  await ctx.openStore(link);

  const actual2 = await ctx.open();

  expect(actual2).toStrictEqual({ kind: 'locked', path: ctx.path });
});

test('it returns locked for a second open through a symlinked folder', async () => {
  const ctx = setupTest();

  await ctx.openStore();

  symlinkSync(ctx.folder, join(ctx.folder, 'alias'));

  const aliased = join(ctx.folder, 'alias', 'store.db');

  const actual3 = await ctx.open(aliased);

  expect(actual3).toStrictEqual({ kind: 'locked', path: aliased });
});

test('it returns locked for a second open through another spelling of the path', async () => {
  const ctx = setupTest();

  await ctx.openStore();

  const spelled = `${ctx.folder}/./store.db`;

  const actual4 = await ctx.open(spelled);

  expect(actual4).toStrictEqual({ kind: 'locked', path: spelled });
});

test('it refuses a store file that has a second hard link', async () => {
  const ctx = setupTest();

  const first = await ctx.openStore();

  await first.close();

  linkSync(ctx.path, join(ctx.folder, 'other.db'));

  const actual5 = await ctx.open();

  expect(actual5).toStrictEqual({ kind: 'hard-linked', path: ctx.path });
});

test('it returns unreadable for a symlink whose target does not exist', async () => {
  const ctx = setupTest();
  const link = join(ctx.folder, 'link.db');

  symlinkSync(join(ctx.folder, 'missing.db'), link);

  const actual = await ctx.open(link);

  expect(actual).toStrictEqual({
    kind: 'unreadable',
    path: link,
    reason: expect.any(String),
  });
});

test('it commits a write whose work waits only on its stream, whose rows the worker sends on later turns', async () => {
  const ctx = setupTest();

  const store = await ctx.openStore();

  await store.withWriteTransaction(async (tx) => {
    await seedItems(demoOwner.toTables(tx), [
      { id: 'item-1', label: 'kettle' },
      { id: 'item-2', label: 'teapot' },
    ]);
  });

  const streamed = await store.withWriteTransaction(async (tx) => {
    const tables = demoOwner.toTables(tx);
    const rows = tables.selectFrom('demo_items').select('id').orderBy('id').stream();

    const ids = await Array.fromAsync(rows, (row) => row.id);

    await seedItems(tables, { id: 'item-3', label: 'cup' });

    return ids;
  });

  const items = await store.withReadTransaction((tx) =>
    demoOwner.toTables(tx).selectFrom('demo_items').select('id').orderBy('id').execute(),
  );

  expect({ streamed, items }).toStrictEqual({
    streamed: ['item-1', 'item-2'],
    items: [{ id: 'item-1' }, { id: 'item-2' }, { id: 'item-3' }],
  });
});

test('it rolls back a write whose work waits a turn outside the database between the rows of its stream, and refuses the stream once the rows it already read run out', async () => {
  const ctx = setupTest();

  const store = await ctx.openStore();

  await store.withWriteTransaction(async (tx) => {
    await seedItems(demoOwner.toTables(tx), { id: 'item-1', label: 'kettle' });
  });

  const seen: string[] = [];
  const iteration = Promise.withResolvers<{ iterating: Promise<void> }>();

  const writing = store.withWriteTransaction(async (tx) => {
    const tables = demoOwner.toTables(tx);

    await seedItems(tables, { id: 'item-2', label: 'teapot' });

    const iterating = (async () => {
      for await (const row of tables.selectFrom('demo_items').select('id').orderBy('id').stream()) {
        seen.push(row.id);

        await new Promise((resolve) => {
          setImmediate(resolve);
        });
      }
    })();

    iteration.resolve({ iterating });

    await iterating;
  });

  const refusal = await readRejection(writing);
  const started = await iteration.promise;
  const iterationEnd = await readRejection(started.iterating);

  const items = await store.withReadTransaction((tx) =>
    demoOwner.toTables(tx).selectFrom('demo_items').select('id').execute(),
  );

  expect({ refusal, iterationEnd, seen, items }).toStrictEqual({
    refusal: expect.objectContaining({ name: 'OutsideWaitError' }),
    iterationEnd: expect.objectContaining({ message: 'this transaction has ended' }),
    seen: ['item-1', 'item-2'],
    items: [{ id: 'item-1' }],
  });
});

test('it logs once that the thread ended, and refuses every later call', async () => {
  const ctx = setupTest();
  const workers = recordWorkers();
  const logged: unknown[] = [];

  const opened = await openSqliteStore(ctx.path, {
    log: (event, fields, level) => {
      logged.push([event, fields, level]);
    },
  });

  invariant(opened.kind === 'opened', 'the store opened');

  const store = opened.store;

  workers[0]?.terminate();

  await store.ended;

  const later = await readRejection(store.readCopyMark());

  await store.close().catch(() => {});

  expect({ isRefused: later instanceof Error, logged }).toStrictEqual({
    isRefused: true,
    logged: [['store.ended', {}, 'error']],
  });
});

test('it logs nothing when the store closes', async () => {
  const ctx = setupTest();
  const workers = recordWorkers();
  const logged: unknown[] = [];

  const opened = await openSqliteStore(ctx.path, {
    log: (event) => {
      logged.push(event);
    },
  });

  invariant(opened.kind === 'opened', 'the store opened');

  const ended = Promise.withResolvers<void>();

  workers[0]?.addEventListener('close', () => {
    ended.resolve();
  });

  await opened.store.close();

  await ended.promise;

  expect(logged).toStrictEqual([]);
});

test('it takes a write while it copies', async () => {
  const ctx = setupTest();

  const store = await ctx.openStore();

  // A lock on the copy's file holds the copy until the test ends the lock.
  const holder = new Database(join(ctx.folder, 'copy.db'));

  holder.run('begin exclusive');

  const copying = store.writeCopy({
    copyID: 'copy-1',
    takenAtMs: 0,
    apart: [],
    dataPath: join(ctx.folder, 'copy.db'),
    apartPath: join(ctx.folder, 'keys.db'),
  });

  // Settles only when the write doesn't wait for the copy.
  await store.withWriteTransaction(() => Promise.resolve());

  holder.run('rollback');
  holder.close();

  const mark = await copying;

  expect(mark).toStrictEqual({
    copyID: 'copy-1',
    takenAtMs: 0,
  });
});

test('it refuses a copy inside a transaction', async () => {
  const ctx = setupTest();

  const store = await ctx.openStore();

  const refused = await store.withWriteTransaction(() =>
    readRejection(
      store.writeCopy({
        copyID: 'copy-1',
        takenAtMs: 0,
        apart: [],
        dataPath: join(ctx.folder, 'copy.db'),
        apartPath: join(ctx.folder, 'keys.db'),
      }),
    ),
  );

  expect({ refused, isCopied: existsSync(join(ctx.folder, 'copy.db')) }).toStrictEqual({
    refused: expect.any(NestedTransactionError),
    isCopied: false,
  });
});

test('it finishes a copy under way before the store closes', async () => {
  const ctx = setupTest();

  const store = await ctx.openStore();

  const holder = new Database(join(ctx.folder, 'copy.db'));

  holder.run('begin exclusive');

  const ended: string[] = [];

  const record = async (name: string, work: Promise<unknown>) => {
    await work;

    ended.push(name);
  };

  const copying = record(
    'copy',
    store.writeCopy({
      copyID: 'copy-1',
      takenAtMs: 0,
      apart: [],
      dataPath: join(ctx.folder, 'copy.db'),
      apartPath: join(ctx.folder, 'keys.db'),
    }),
  );

  await store.readCopyMark();

  const closing = record('close', store.close());

  holder.run('rollback');
  holder.close();

  await Promise.all([copying, closing]);

  expect(ended).toStrictEqual(['copy', 'close']);
});

test('it logs nothing when the thread ends in the middle of a close', async () => {
  const ctx = setupTest();
  const workers = recordWorkers();
  const logged: unknown[] = [];

  const opened = await openSqliteStore(ctx.path, {
    log: (event) => {
      logged.push(event);
    },
  });

  invariant(opened.kind === 'opened', 'the store opened');

  const closing = toSettledResult(opened.store.close());

  workers[0]?.terminate();

  await closing;

  expect(logged).toStrictEqual([]);
});
