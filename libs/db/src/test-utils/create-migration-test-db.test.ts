import { expect, onTestFinished, test } from 'bun:test';
import { stat } from 'node:fs/promises';
import type { Kysely } from 'kysely';
import { sql } from 'kysely';
import { z } from 'zod';
import { devicesMigration } from '../migrations/0077-devices-migration';
import { readQueryRows } from '../read-query-rows';
import { createMigrationTestDB } from './create-migration-test-db';

function setupTest() {
  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  return {
    open: async (options: Parameters<typeof createMigrationTestDB>[0] = {}) => {
      const testDB = await createMigrationTestDB(options);

      return stack.use(testDB);
    },
    readTableNames: async (db: Kysely<unknown>) => {
      const rows = await readQueryRows(
        sql`select name from sqlite_master
          where type = 'table' and name in ('images', 'devices', 'task_waits') order by name`,
        db,
        z.object({ name: z.string() }),
      );

      return rows.map((row) => row.name);
    },
  };
}

test('it holds the tables of every migration when no migration is named', async () => {
  const ctx = setupTest();

  const testDB = await ctx.open();
  const shortIDs = await sql`select short_id from actions`.execute(testDB.db);

  expect(shortIDs.rows).toStrictEqual([]);
});

test('it leaves out the tables of the named migration and keeps those of the one before it', async () => {
  const ctx = setupTest();

  const testDB = await ctx.open({ before: devicesMigration });
  const names = await ctx.readTableNames(testDB.db);

  expect(names).toStrictEqual(['images']);
});

test('it rejects a migration that the schema does not register', async () => {
  const ctx = setupTest();
  const unregistered = { ...devicesMigration };
  const opened = ctx.open({ before: unregistered });

  await Promise.allSettled([opened]);

  await expect(opened).rejects.toThrow();
});

test('it gives each call a database of its own', async () => {
  const ctx = setupTest();

  const first = await ctx.open();
  const second = await ctx.open();

  await sql`insert into records (recorded_at, kind, snapshot_hash, payload)
    values (1, 'owner_message', 'snapshot', '{}')`.execute(first.db);

  const firstRows = await sql`select kind from records`.execute(first.db);
  const secondRows = await sql`select kind from records`.execute(second.db);

  expect([firstRows.rows, secondRows.rows]).toStrictEqual([[{ kind: 'owner_message' }], []]);
});

test('it removes the database folder when disposed', async () => {
  const ctx = setupTest();

  const testDB = await ctx.open();

  await testDB[Symbol.asyncDispose]();

  const statted = stat(testDB.directory);

  await Promise.allSettled([statted]);

  await expect(statted).rejects.toMatchObject({ code: 'ENOENT' });
});

test('it passes each statement of the database to the log it is given', async () => {
  const ctx = setupTest();
  const statements: string[] = [];

  const testDB = await ctx.open({
    log: (event) => {
      statements.push(event.query.sql);
    },
  });

  await sql`select 1`.execute(testDB.db);

  expect(statements).toStrictEqual(['select 1']);
});
