import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readRejection } from '@heynixie/storage/test-utils';
import { Kysely, sql } from 'kysely';
import { z } from 'zod';
import { buildSqliteWorkerDialect } from './build-sqlite-worker-dialect.ts';

async function setupTest() {
  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  const directory = await mkdtemp(join(tmpdir(), 'nixie-dialect-'));

  stack.defer(() => rm(directory, { recursive: true, force: true }));

  const path = join(directory, 'nixie.db');

  const db = new Kysely<unknown>({ dialect: buildSqliteWorkerDialect(path) });

  stack.defer(() => db.destroy());

  return { stack, path, db };
}

test('it opens the database in WAL mode with a full sync on every commit', async () => {
  const ctx = await setupTest();
  const journal = await sql`pragma journal_mode`.execute(ctx.db);
  const synchronous = await sql`pragma synchronous`.execute(ctx.db);

  expect(journal.rows).toStrictEqual([{ journal_mode: 'wal' }]);
  expect(synchronous.rows).toStrictEqual([{ synchronous: 2 }]);
});

test('it waits 5 s for another connection by default', async () => {
  const ctx = await setupTest();
  const result = await sql`pragma busy_timeout`.execute(ctx.db);

  expect(result.rows).toStrictEqual([{ timeout: 5000 }]);
});

test('it waits for another connection as long as the caller asks', async () => {
  const ctx = await setupTest();

  const short = new Kysely<unknown>({
    dialect: buildSqliteWorkerDialect(`${ctx.path}-short`, { busyTimeoutMs: 50 }),
  });

  ctx.stack.defer(() => short.destroy());

  const result = await sql`pragma busy_timeout`.execute(short);

  expect(result.rows).toStrictEqual([{ timeout: 50 }]);
});

test('it leaves secure delete off unless the caller asks for it', async () => {
  const ctx = await setupTest();

  const keys = new Kysely<unknown>({
    dialect: buildSqliteWorkerDialect(`${ctx.path}-keys`, { secureDelete: true }),
  });

  ctx.stack.defer(() => keys.destroy());

  const plain = await sql`pragma secure_delete`.execute(ctx.db);
  const secure = await sql`pragma secure_delete`.execute(keys);

  expect(plain.rows).toStrictEqual([{ secure_delete: 0 }]);
  expect(secure.rows).toStrictEqual([{ secure_delete: 1 }]);
});

test('it reads a database that the caller opens read-only, and refuses a write to it', async () => {
  const ctx = await setupTest();

  await sql`create table notes (title text not null)`.execute(ctx.db);
  await sql`insert into notes (title) values ('kept')`.execute(ctx.db);

  const reader = new Kysely<unknown>({
    dialect: buildSqliteWorkerDialect(ctx.path, { readonly: true }),
  });

  ctx.stack.defer(() => reader.destroy());

  const rows = await sql`select title from notes`.execute(reader);

  const insert = sql`insert into notes (title) values ('refused')`.execute(reader);

  expect(rows.rows).toStrictEqual([{ title: 'kept' }]);

  const rejection = await readRejection(insert);

  expect(rejection).toMatchObject({ name: 'DatabaseError', code: 'SQLITE_READONLY' });
});

test('it refuses a missing database that the caller opens read-only, and creates no file', async () => {
  const ctx = await setupTest();

  const missing = `${ctx.path}-missing`;

  const reader = new Kysely<unknown>({
    dialect: buildSqliteWorkerDialect(missing, { readonly: true }),
  });

  ctx.stack.defer(() => reader.destroy());

  const select = sql`select 1`.execute(reader);

  const rejection = await readRejection(select);

  expect(rejection).toMatchObject({ name: 'DatabaseError', code: 'SQLITE_CANTOPEN' });

  const created = await Bun.file(missing).exists();

  expect(created).toBeFalse();
});

test('it reports the inserted row ID and the affected row count', async () => {
  const ctx = await setupTest();

  await sql`create table notes (id integer primary key, title text not null)`.execute(ctx.db);
  await sql`insert into notes (title) values ('first')`.execute(ctx.db);

  const result = await sql`insert into notes (title) values ('second')`.execute(ctx.db);

  expect(result.insertId).toBe(2n);
  expect(result.numAffectedRows).toBe(1n);
});

test('it returns the rows of a statement with RETURNING', async () => {
  const ctx = await setupTest();

  await sql`create table notes (id integer primary key, title text not null)`.execute(ctx.db);

  const result = await sql`insert into notes (title) values ('first') returning id, title`.execute(
    ctx.db,
  );

  expect(result.rows).toStrictEqual([{ id: 1, title: 'first' }]);
});

test('it rejects a failed statement with the SQLite result code', async () => {
  const ctx = await setupTest();

  await sql`create table notes (id integer primary key, title text not null unique)`.execute(
    ctx.db,
  );

  await sql`insert into notes (title) values ('same')`.execute(ctx.db);

  const insert = sql`insert into notes (title) values ('same')`.execute(ctx.db);

  const rejection = await readRejection(insert);

  expect(rejection).toMatchObject({
    name: 'DatabaseError',
    code: 'SQLITE_CONSTRAINT_UNIQUE',
  });
});

test('it loses no update when 2 connections race read-then-write transactions', async () => {
  const ctx = await setupTest();

  const other = new Kysely<unknown>({ dialect: buildSqliteWorkerDialect(ctx.path) });

  ctx.stack.defer(() => other.destroy());

  await sql`create table counter (id integer primary key, value integer not null)`.execute(ctx.db);
  await sql`insert into counter (id, value) values (1, 0)`.execute(ctx.db);

  // A plain BEGIN fails most of these with "database is locked", and BEGIN IMMEDIATE queues them.
  await Promise.all(
    [ctx.db, other].flatMap((db) =>
      Array.from({ length: 25 }, () =>
        db.transaction().execute(async (tx) => {
          const result = await sql`select value from counter`.execute(tx);

          const [row] = z.tuple([z.object({ value: z.number() })]).parse(result.rows);

          await sql`update counter set value = ${row.value + 1}`.execute(tx);
        }),
      ),
    ),
  );

  const result = await sql`select value from counter`.execute(ctx.db);

  expect(result.rows).toStrictEqual([{ value: 50 }]);
});

test('it opens 2 connections that write to a new file at once without a busy error', async () => {
  const ctx = await setupTest();

  const paths = Array.from({ length: 10 }, (_, index) => `${ctx.path}-${String(index)}`);

  const pairs = paths.map((path) => ({
    first: new Kysely<unknown>({ dialect: buildSqliteWorkerDialect(path) }),
    second: new Kysely<unknown>({ dialect: buildSqliteWorkerDialect(path) }),
  }));

  const handles = pairs.flatMap((pair) => [pair.first, pair.second]);

  ctx.stack.defer(async () => {
    await Promise.all(handles.map((db) => db.destroy()));
  });

  await Promise.all(
    handles.flatMap((db) =>
      Array.from({ length: 10 }, () =>
        db.transaction().execute(async (tx) => {
          await sql`create table if not exists hits (id integer primary key)`.execute(tx);
          await sql`insert into hits default values`.execute(tx);
        }),
      ),
    ),
  );

  const counts = await Promise.all(
    pairs.map((pair) => sql`select count(*) as count from hits`.execute(pair.first)),
  );

  expect(counts.map((count) => count.rows)).toStrictEqual(
    Array.from({ length: 10 }, () => [{ count: 20 }]),
  );
});

test('it keeps the event loop free while a long query runs', async () => {
  const ctx = await setupTest();

  // The worker answers this once it has started, so the long query below begins at once.
  await sql`select 1`.execute(ctx.db);

  const order: string[] = [];

  const query = sql`with recursive n(i) as (select 1 union all select i + 1 from n where i < 300000)
    select count(*) from n`.execute(ctx.db);

  setTimeout(() => {
    order.push('timer');
  }, 0);

  await query;

  order.push('query');

  expect(order).toStrictEqual(['timer', 'query']);
});

test('it refuses a parameter that bun:sqlite cannot bind', async () => {
  const ctx = await setupTest();

  await sql`create table notes (id integer primary key, written text)`.execute(ctx.db);

  const insert = sql`insert into notes (written) values (${new Date(0)})`.execute(ctx.db);

  const rejection = await readRejection(insert);

  expect(rejection).toStrictEqual(new TypeError('bun:sqlite cannot bind a parameter of type Date'));

  const notes = await sql`select id from notes`.execute(ctx.db);

  expect(notes.rows).toStrictEqual([]);
});

test('it refuses a transaction with an isolation level', async () => {
  const ctx = await setupTest();

  const transaction = ctx.db
    .transaction()
    .setIsolationLevel('serializable')
    .execute(() => Promise.resolve());

  const rejection = await readRejection(transaction);

  expect(rejection).toStrictEqual(
    new Error('SQLite transactions take no isolation level or access mode'),
  );
});

test('it fails the rest of a transaction that SQLite rolled back on its own, and commits none of it', async () => {
  const ctx = await setupTest();

  await sql`create table notes (id text primary key)`.execute(ctx.db);
  await sql`create table refused (id text primary key)`.execute(ctx.db);

  await sql`create trigger refuse before insert on refused
    begin select raise(rollback, 'refused'); end`.execute(ctx.db);

  const transaction = ctx.db.transaction().execute(async (tx) => {
    await sql`insert into notes (id) values ('before')`.execute(tx);
    await sql`insert into refused (id) values ('r1')`.execute(tx).catch(() => {});
    await sql`insert into notes (id) values ('after')`.execute(tx);
  });

  const rejection = await readRejection(transaction);

  expect(rejection).toMatchObject({
    name: 'DatabaseError',
    message: 'SQLite rolled the transaction back after an earlier error',
  });

  const notes = await sql`select id from notes`.execute(ctx.db);

  expect(notes.rows).toStrictEqual([]);
});

test('it rejects the next query of a transaction that was open when the database closed', async () => {
  const ctx = await setupTest();

  await sql`create table notes (id text primary key)`.execute(ctx.db);

  const opened = Promise.withResolvers<void>();
  const closed = Promise.withResolvers<void>();

  const transaction = ctx.db.transaction().execute(async (tx) => {
    await sql`insert into notes (id) values ('first')`.execute(tx);

    opened.resolve();

    await closed.promise;

    await sql`insert into notes (id) values ('second')`.execute(tx);
  });

  await opened.promise;

  await ctx.db.destroy();

  closed.resolve();

  const rejection = await readRejection(transaction);

  expect(rejection).toStrictEqual(new Error('the SQLite worker has stopped'));
});

test('it rejects a query that waited on the worker while the database closed', async () => {
  const ctx = await setupTest();

  await sql`create table notes (id text primary key)`.execute(ctx.db);

  const opened = Promise.withResolvers<void>();
  const closing = Promise.withResolvers<void>();

  const transaction = ctx.db.transaction().execute(async (tx) => {
    opened.resolve();

    await closing.promise;

    await sql`insert into notes (id) values ('late')`.execute(tx);
  });

  await opened.promise;

  const destroyed = ctx.db.destroy();

  closing.resolve();

  await destroyed;

  const rejection = await readRejection(transaction);

  expect(rejection).toStrictEqual(new Error('the SQLite worker has stopped'));
});

test('it runs every statement of a block of SQL without parameters', async () => {
  const ctx = await setupTest();

  await sql`create table notes (id text primary key); create table tags (id text primary key)`.execute(
    ctx.db,
  );

  const tables =
    await sql`select name from sqlite_schema where type = 'table' order by name`.execute(ctx.db);

  expect(tables.rows).toStrictEqual([{ name: 'notes' }, { name: 'tags' }]);
});
