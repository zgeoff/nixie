import { Database } from 'bun:sqlite';
import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'kysely';
import type { Kysely } from 'kysely';
import { startDatabase } from '../database/start-database';
import { memoryPinProposalsMigration } from '../migrations/0025-memory-pin-proposals-migration';
import { actionCancelMigration } from '../migrations/0033-action-cancel-migration';
import { webFetchPagesMigration } from '../migrations/0037-web-fetch-pages-migration';
import { clientDevicesMigration } from '../migrations/0096-client-devices-migration';
import { proposalsPromptFamilyMigration } from '../migrations/0097-proposals-prompt-family-migration';
import { memoryItemErasureMigration } from '../migrations/0098-memory-item-erasure-migration';
import { placesMigration } from '../migrations/0100-places-migration';
import { erasureTargetIndexMigration } from '../migrations/0102-erasure-target-index-migration';
import { expiredKeysMigration } from '../migrations/0103-expired-keys-migration';
import { dropKnownContactsMigration } from '../migrations/0105-drop-known-contacts-migration';
import { nixieSchema } from '../schema/nixie-schema';
import { SchemaTooNewError } from '../schema/schema-too-new-error';
import { buildGrowingSchema } from '../test-utils/build-growing-schema';
import { buildSchemaBefore } from '../test-utils/build-schema-before';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import type { BuildSchema, Migration } from '../types';
import { closeToOlderReaders } from './close-to-older-readers';
import { pauseMigrationVersion } from './pause-migration-version';
import { reopenToOlderReaders } from './reopen-to-older-readers';
import { runMigrations } from './run-migrations';
import { spendMigrationVersion } from './spend-migration-version';

async function setupTest() {
  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  const directory = await mkdtemp(join(tmpdir(), 'nixie-migrations-'));

  stack.defer(() => rm(directory, { recursive: true, force: true }));

  const db = startDatabase(join(directory, 'nixie.db'));

  stack.defer(() => db.destroy());

  return {
    directory,
    db,
    openBefore: async (migration: Migration) => {
      const testDB = await createMigrationTestDB({ before: migration });

      return stack.use(testDB);
    },
  };
}

test('it runs each pending migration and records the schema it writes and its oldest reader', async () => {
  const ctx = await setupTest();

  const report = await runMigrations(ctx.db, {
    schema: {
      migrations: [
        {
          name: 'create notes',
          up: async (tx) => {
            await sql`create table notes (id text primary key)`.execute(tx);
          },
        },
        {
          name: 'add a title',
          up: async (tx) => {
            await sql`alter table notes add column title text not null default ''`.execute(tx);
          },
        },
      ],
      oldestReader: 1,
    },
    copyDir: ctx.directory,
  });

  const stored = await sql`select version, oldest_reader from schema_version`.execute(ctx.db);
  const columns = await sql`select name from pragma_table_info('notes')`.execute(ctx.db);

  expect(report).toStrictEqual({ from: 0, to: 2, copyPath: null });
  expect(stored.rows).toStrictEqual([{ version: 2, oldest_reader: 1 }]);
  expect(columns.rows).toStrictEqual([{ name: 'id' }, { name: 'title' }]);
});

test('it rolls back a failed migration together with its schema version', async () => {
  const ctx = await setupTest();

  const run = runMigrations(ctx.db, {
    schema: {
      migrations: [
        {
          name: 'create notes',
          up: async (tx) => {
            await sql`create table notes (id text primary key)`.execute(tx);
          },
        },
        {
          name: 'create tags, then fail',
          up: async (tx) => {
            await sql`create table tags (id text primary key)`.execute(tx);

            throw new Error('the migration failed');
          },
        },
      ],
      oldestReader: 0,
    },
    copyDir: ctx.directory,
  });

  await run.catch(() => {});

  const stored = await sql`select version from schema_version`.execute(ctx.db);

  const tables =
    await sql`select name from sqlite_schema where type = 'table' order by name`.execute(ctx.db);

  expect(run).rejects.toThrowWithMessage(Error, 'the migration failed');
  expect(stored.rows).toStrictEqual([{ version: 1 }]);
  expect(tables.rows).toStrictEqual([{ name: 'notes' }, { name: 'schema_version' }]);
});

test('it rolls back a migration that writes the schema version itself', async () => {
  const ctx = await setupTest();

  const run = runMigrations(ctx.db, {
    schema: {
      migrations: [
        {
          name: 'create notes',
          up: async (tx) => {
            await sql`create table notes (id text primary key)`.execute(tx);
          },
        },
        {
          name: 'create tags and set the version',
          up: async (tx) => {
            await sql`create table tags (id text primary key)`.execute(tx);
            await sql`update schema_version set version = 5 where id = 1`.execute(tx);
          },
        },
      ],
      oldestReader: 0,
    },
    copyDir: ctx.directory,
  });

  await run.catch(() => {});

  const stored = await sql`select version from schema_version`.execute(ctx.db);

  const tables =
    await sql`select name from sqlite_schema where type = 'table' order by name`.execute(ctx.db);

  expect(run).rejects.toThrowWithMessage(
    Error,
    'schema_version moved during migration create tags and set the version',
  );

  expect(stored.rows).toStrictEqual([{ version: 1 }]);
  expect(tables.rows).toStrictEqual([{ name: 'notes' }, { name: 'schema_version' }]);
});

test('it copies the database with VACUUM INTO before the first migration of a release', async () => {
  const ctx = await setupTest();

  await runMigrations(ctx.db, {
    schema: {
      migrations: [
        {
          name: 'create notes',
          up: async (tx) => {
            await sql`create table notes (id text primary key)`.execute(tx);
          },
        },
      ],
      oldestReader: 0,
    },
    copyDir: ctx.directory,
  });

  await sql`insert into notes (id) values ('n1')`.execute(ctx.db);

  const report = await runMigrations(ctx.db, {
    schema: {
      migrations: [
        {
          name: 'create notes',
          up: async (tx) => {
            await sql`create table notes (id text primary key)`.execute(tx);
          },
        },
        {
          name: 'create tags',
          up: async (tx) => {
            await sql`create table tags (id text primary key)`.execute(tx);
          },
        },
      ],
      oldestReader: 0,
    },
    copyDir: ctx.directory,
  });

  const copy = new Database(join(ctx.directory, 'nixie-schema-1.db'), { readonly: true });

  onTestFinished(() => {
    copy.close();
  });

  expect(report).toStrictEqual({
    from: 1,
    to: 2,
    copyPath: join(ctx.directory, 'nixie-schema-1.db'),
  });

  expect(copy.query('select version from schema_version').all()).toStrictEqual([{ version: 1 }]);
  expect(copy.query('select id from notes').all()).toStrictEqual([{ id: 'n1' }]);
});

test('it takes no copy of a database that holds no schema yet', async () => {
  const ctx = await setupTest();

  const report = await runMigrations(ctx.db, {
    schema: {
      migrations: [
        {
          name: 'create notes',
          up: async (tx) => {
            await sql`create table notes (id text primary key)`.execute(tx);
          },
        },
      ],
      oldestReader: 0,
    },
    copyDir: ctx.directory,
  });

  expect(report.copyPath).toBeNull();

  const names = await readdir(ctx.directory);

  expect(names.toSorted()).toStrictEqual(['nixie.db', 'nixie.db-shm', 'nixie.db-wal']);
});

test('it takes no copy when no migration is pending', async () => {
  const ctx = await setupTest();

  const schema: BuildSchema = {
    migrations: [
      {
        name: 'create notes',
        up: async (tx) => {
          await sql`create table notes (id text primary key)`.execute(tx);
        },
      },
    ],
    oldestReader: 0,
  };

  await runMigrations(ctx.db, { schema, copyDir: ctx.directory });

  const report = await runMigrations(ctx.db, { schema, copyDir: ctx.directory });

  expect(report).toStrictEqual({ from: 1, to: 1, copyPath: null });

  const names = await readdir(ctx.directory);

  expect(names.toSorted()).toStrictEqual(['nixie.db', 'nixie.db-shm', 'nixie.db-wal']);
});

test('it refuses a schema newer than the build reads, and names the copy to restore', async () => {
  const ctx = await setupTest();

  await sql`create table schema_version (id integer primary key, version integer not null,
    oldest_reader integer not null)`.execute(ctx.db);

  await sql`insert into schema_version (id, version, oldest_reader) values (1, 3, 3)`.execute(
    ctx.db,
  );

  await writeFile(join(ctx.directory, 'nixie-schema-1.db'), '');
  await writeFile(join(ctx.directory, 'nixie-schema-2.db'), '');

  const run = runMigrations(ctx.db, {
    schema: {
      migrations: [
        { name: 'one', up: () => Promise.resolve() },
        { name: 'two', up: () => Promise.resolve() },
      ],
      oldestReader: 0,
    },
    copyDir: ctx.directory,
  });

  await run.catch(() => {});

  expect(run).rejects.toThrowWithMessage(
    Error,
    `database schema 3 needs a build that writes schema 3 or later, and this build writes schema 2: restore ${join(ctx.directory, 'nixie-schema-2.db')}, the copy taken before an upgrade`,
  );
});

test('it tells a refused build to restore a backup when no older copy exists', async () => {
  const ctx = await setupTest();

  await sql`create table schema_version (id integer primary key, version integer not null,
    oldest_reader integer not null)`.execute(ctx.db);

  await sql`insert into schema_version (id, version, oldest_reader) values (1, 3, 3)`.execute(
    ctx.db,
  );

  const run = runMigrations(ctx.db, {
    schema: { migrations: [{ name: 'one', up: () => Promise.resolve() }], oldestReader: 0 },
    copyDir: ctx.directory,
  });

  await run.catch(() => {});

  expect(run).rejects.toThrowWithMessage(
    Error,
    `database schema 3 needs a build that writes schema 3 or later, and this build writes schema 1: no copy of schema 1 or older sits in ${ctx.directory}, so restore a backup`,
  );
});

test('it opens a newer schema that the build can still read, and leaves it as it is', async () => {
  const ctx = await setupTest();

  await sql`create table schema_version (id integer primary key, version integer not null,
    oldest_reader integer not null)`.execute(ctx.db);

  await sql`insert into schema_version (id, version, oldest_reader) values (1, 3, 2)`.execute(
    ctx.db,
  );

  const report = await runMigrations(ctx.db, {
    schema: {
      migrations: [
        { name: 'one', up: () => Promise.resolve() },
        { name: 'two', up: () => Promise.resolve() },
      ],
      oldestReader: 0,
    },
    copyDir: ctx.directory,
  });

  const stored = await sql`select version, oldest_reader from schema_version`.execute(ctx.db);

  expect(report).toStrictEqual({ from: 3, to: 3, copyPath: null });
  expect(stored.rows).toStrictEqual([{ version: 3, oldest_reader: 2 }]);
});

test('it runs the writer check first in every transaction and applies nothing when it fails', async () => {
  const ctx = await setupTest();

  const run = runMigrations(ctx.db, {
    schema: {
      migrations: [
        {
          name: 'create notes',
          up: async (tx) => {
            await sql`create table notes (id text primary key)`.execute(tx);
          },
        },
      ],
      oldestReader: 0,
    },
    copyDir: ctx.directory,
    requireWriter: () => Promise.reject(new Error('stale writer')),
  });

  await run.catch(() => {});

  const tables = await sql`select name from sqlite_schema where type = 'table'`.execute(ctx.db);

  expect(run).rejects.toThrowWithMessage(Error, 'stale writer');
  expect(tables.rows).toStrictEqual([]);
});

test('it keeps the child rows when a migration rebuilds their parent table', async () => {
  const ctx = await setupTest();

  const createTables: Migration = {
    name: 'create tasks and steps',
    up: async (tx) => {
      await sql`create table tasks (id text primary key)`.execute(tx);

      await sql`create table steps (id text primary key,
        task_id text not null references tasks (id) on delete cascade)`.execute(tx);
    },
  };

  await runMigrations(ctx.db, {
    schema: { migrations: [createTables], oldestReader: 0 },
    copyDir: ctx.directory,
  });

  await sql`insert into tasks (id) values ('t1')`.execute(ctx.db);
  await sql`insert into steps (id, task_id) values ('s1', 't1')`.execute(ctx.db);

  await runMigrations(ctx.db, {
    schema: {
      migrations: [
        createTables,
        {
          name: 'rebuild tasks with a title',
          up: async (tx) => {
            await sql`create table tasks_new (id text primary key, title text not null default '')`.execute(
              tx,
            );

            await sql`insert into tasks_new (id) select id from tasks`.execute(tx);
            await sql`drop table tasks`.execute(tx);
            await sql`alter table tasks_new rename to tasks`.execute(tx);
          },
        },
      ],
      oldestReader: 0,
    },
    copyDir: ctx.directory,
  });

  const steps = await sql`select id from steps`.execute(ctx.db);
  const foreignKeys = await sql`pragma foreign_keys`.execute(ctx.db);

  expect(steps.rows).toStrictEqual([{ id: 's1' }]);
  expect(foreignKeys.rows).toStrictEqual([{ foreign_keys: 1 }]);
});

test('it fails a migration that leaves a foreign key violation', async () => {
  const ctx = await setupTest();

  const run = runMigrations(ctx.db, {
    schema: {
      migrations: [
        {
          name: 'create a step without its task',
          up: async (tx) => {
            await sql`create table tasks (id text primary key)`.execute(tx);

            await sql`create table steps (id text primary key,
              task_id text not null references tasks (id))`.execute(tx);

            await sql`insert into steps (id, task_id) values ('s1', 'missing')`.execute(tx);
          },
        },
      ],
      oldestReader: 0,
    },
    copyDir: ctx.directory,
  });

  await run.catch(() => {});

  const stored = await sql`select version from schema_version`.execute(ctx.db);

  expect(run).rejects.toThrowWithMessage(
    Error,
    'migration create a step without its task leaves 1 foreign key violations',
  );

  expect(stored.rows).toStrictEqual([{ version: 0 }]);
});

test('it lets the build before read a database that a failed upgrade left between versions', async () => {
  const ctx = await setupTest();

  const one: Migration = { name: 'one', up: () => Promise.resolve() };
  const two: Migration = { name: 'two', up: () => Promise.resolve() };

  await runMigrations(ctx.db, {
    schema: { migrations: [one], oldestReader: 0 },
    copyDir: ctx.directory,
  });

  await runMigrations(ctx.db, {
    schema: {
      migrations: [one, two, { name: 'three', up: () => Promise.reject(new Error('failed')) }],
      oldestReader: 3,
    },
    copyDir: ctx.directory,
  }).catch(() => {});

  const report = await runMigrations(ctx.db, {
    schema: { migrations: [one, two], oldestReader: 0 },
    copyDir: ctx.directory,
  });

  expect(report).toStrictEqual({ from: 2, to: 2, copyPath: null });
});

test('it refuses a schema older than the pause migration while a pause holds the gate closed', async () => {
  const ctx = await setupTest();

  await runMigrations(ctx.db, {
    schema: { ...nixieSchema, oldestReader: 35 },
    copyDir: ctx.directory,
  });

  await ctx.db.transaction().execute((tx) => closeToOlderReaders(tx, pauseMigrationVersion));

  const run = runMigrations(ctx.db, {
    schema: {
      migrations: nixieSchema.migrations.slice(0, pauseMigrationVersion - 1),
      oldestReader: 35,
    },
    copyDir: ctx.directory,
  });

  await Promise.allSettled([run]);

  expect(run).rejects.toBeInstanceOf(SchemaTooNewError);
});

test('it refuses the release before the spending stop tables while a spending pause holds the gate closed', async () => {
  const ctx = await setupTest();

  await runMigrations(ctx.db, {
    schema: { ...nixieSchema, oldestReader: 35 },
    copyDir: ctx.directory,
  });

  await ctx.db.transaction().execute((tx) => closeToOlderReaders(tx, spendMigrationVersion));

  const run = runMigrations(ctx.db, {
    schema: {
      migrations: nixieSchema.migrations.slice(0, spendMigrationVersion - 1),
      oldestReader: 35,
    },
    copyDir: ctx.directory,
  });

  await Promise.allSettled([run]);

  expect(run).rejects.toBeInstanceOf(SchemaTooNewError);
});

test('it keeps a closed gate closed when a migration runs, and reopens to the migration value', async () => {
  const ctx = await setupTest();

  await runMigrations(ctx.db, {
    schema: { ...nixieSchema, oldestReader: 35 },
    copyDir: ctx.directory,
  });

  await ctx.db.transaction().execute((tx) => closeToOlderReaders(tx, pauseMigrationVersion));

  await runMigrations(ctx.db, {
    schema: {
      migrations: [
        ...nixieSchema.migrations,
        {
          name: 'a later migration',
          up: async (tx) => {
            await sql`create table later_notes (id text primary key)`.execute(tx);
          },
        },
      ],
      oldestReader: 40,
    },
    copyDir: ctx.directory,
  });

  const closed = await sql`select oldest_reader, open_oldest_reader from schema_version`.execute(
    ctx.db,
  );

  await ctx.db.transaction().execute((tx) => reopenToOlderReaders(tx));

  const reopened = await sql`select oldest_reader, open_oldest_reader from schema_version`.execute(
    ctx.db,
  );

  const olderRelease = await runMigrations(ctx.db, {
    schema: {
      migrations: nixieSchema.migrations.slice(0, pauseMigrationVersion - 1),
      oldestReader: 35,
    },
    copyDir: ctx.directory,
  });

  expect(closed.rows).toStrictEqual([
    { oldest_reader: pauseMigrationVersion, open_oldest_reader: 40 },
  ]);

  expect(reopened.rows).toStrictEqual([{ oldest_reader: 40, open_oldest_reader: null }]);
  expect(olderRelease.to).toBe(nixieSchema.migrations.length + 1);
});

test('it keeps the newest 3 copies of the database and removes the older ones', async () => {
  const ctx = await setupTest();

  for (const count of [1, 2, 3, 4, 5]) {
    await runMigrations(ctx.db, { schema: buildGrowingSchema(count), copyDir: ctx.directory });
  }

  const names = await readdir(ctx.directory);

  expect(names.toSorted()).toStrictEqual([
    'nixie-schema-2.db',
    'nixie-schema-3.db',
    'nixie-schema-4.db',
    'nixie.db',
    'nixie.db-shm',
    'nixie.db-wal',
  ]);
});

test('it sorts copy versions as numbers, so it prunes a copy of 8 before one of 10', async () => {
  const ctx = await setupTest();

  await runMigrations(ctx.db, { schema: buildGrowingSchema(1), copyDir: ctx.directory });

  for (const version of [8, 9, 10]) {
    await writeFile(join(ctx.directory, `nixie-schema-${version}.db`), 'older');
  }

  await runMigrations(ctx.db, { schema: buildGrowingSchema(2), copyDir: ctx.directory });

  const names = await readdir(ctx.directory);

  const copies = names.filter((name) => name.startsWith('nixie-schema-'));

  expect(copies.toSorted()).toStrictEqual([
    'nixie-schema-1.db',
    'nixie-schema-10.db',
    'nixie-schema-9.db',
  ]);
});

test('it keeps the copy just taken when copies of a higher version sit beside it', async () => {
  const ctx = await setupTest();

  await runMigrations(ctx.db, { schema: buildGrowingSchema(1), copyDir: ctx.directory });

  for (const version of [7, 8, 9]) {
    await writeFile(join(ctx.directory, `nixie-schema-${version}.db`), 'newer');
  }

  const report = await runMigrations(ctx.db, {
    schema: buildGrowingSchema(2),
    copyDir: ctx.directory,
  });

  const names = await readdir(ctx.directory);

  const copies = names.filter((name) => name.startsWith('nixie-schema-'));

  expect(report.copyPath).toBe(join(ctx.directory, 'nixie-schema-1.db'));

  expect(copies.toSorted()).toStrictEqual([
    'nixie-schema-1.db',
    'nixie-schema-8.db',
    'nixie-schema-9.db',
  ]);
});

test('it removes a stale partial copy on a start that takes a copy', async () => {
  const ctx = await setupTest();

  await runMigrations(ctx.db, { schema: buildGrowingSchema(1), copyDir: ctx.directory });
  await writeFile(join(ctx.directory, 'nixie-schema-5.db.partial'), 'half');
  await runMigrations(ctx.db, { schema: buildGrowingSchema(2), copyDir: ctx.directory });

  const names = await readdir(ctx.directory);

  const copies = names.filter((name) => name.startsWith('nixie-schema-'));

  expect(copies).toStrictEqual(['nixie-schema-1.db']);
});

test.each([
  [96, clientDevicesMigration],
  [98, memoryItemErasureMigration],
  [100, placesMigration],
  [102, erasureTargetIndexMigration],
  [103, expiredKeysMigration],
  [105, dropKnownContactsMigration],
])(
  'it refuses to open a database upgraded through migration %i to the release before it',
  async (version, migration) => {
    const ctx = await setupTest();
    const testDB = await ctx.openBefore(migration);

    await runMigrations(testDB.db, { schema: nixieSchema, copyDir: testDB.directory });

    const run = runMigrations(testDB.db, {
      schema: { migrations: nixieSchema.migrations.slice(0, version - 1), oldestReader: 0 },
      copyDir: testDB.directory,
    });

    await Promise.allSettled([run]);

    expect(run).rejects.toBeInstanceOf(SchemaTooNewError);
  },
);

test.each([
  {
    version: 25,
    migration: memoryPinProposalsMigration,
    schema: buildSchemaBefore(nixieSchema, proposalsPromptFamilyMigration),
    writeRows: async (db: Kysely<unknown>) => {
      await sql`insert into records (sequence, recorded_at, kind, snapshot_hash, payload)
        values (1, 1767225600000, 'memory.proposed', 'snapshot-a', '{}'),
          (2, 1767229200000, 'memory.proposal_rejected', 'snapshot-a', '{}')`.execute(db);

      await sql`insert into memory_proposals (proposal_id, item_id, is_new_item, operation,
        target_version, is_pinned, review_reason, status, action_hash, sealed, evidence, origin,
        source, task_id, thread, cap_group, checks, model, notice_key, created_sequence, created_at,
        lapse_at, resolved_sequence, kind, subject) values
        ('5a0e7c3d-2b9f-4f61-a8d4-3c6e1b7f0a92', '8d2e4b71-0c5f-4e9a-b3d6-1f7a9c2e5b80', 0, 'remember',
          3, 1, 'checker_unsure', 'rejected', 'hash-a', 'sealed-a', '{"quote":"Plays cello"}', 'task',
          'untrusted', 'task-a', 'thread-a', 'group-a', '{"pin":"review"}', 'model-a', 'notice-a', 1,
          1767225600000, 1767830400000, 2, 'preference', 'shared')`.execute(db);

      await sql`insert into memory_proposal_merges (merge_id, proposal_id, origin, sequence,
        recorded_at) values
        ('merge-a', '5a0e7c3d-2b9f-4f61-a8d4-3c6e1b7f0a92', 'memory_writer', 1, 1767225600000)`.execute(
        db,
      );
    },
    read: async (db: Kysely<unknown>) => {
      const proposals = await sql`select * from memory_proposals`.execute(db);
      const broken = await sql`select * from pragma_foreign_key_check`.execute(db);

      return { proposals: proposals.rows, broken: broken.rows };
    },
    expected: {
      proposals: [
        {
          proposal_id: '5a0e7c3d-2b9f-4f61-a8d4-3c6e1b7f0a92',
          item_id: '8d2e4b71-0c5f-4e9a-b3d6-1f7a9c2e5b80',
          is_new_item: 0,
          operation: 'remember',
          target_version: 3,
          is_pinned: 1,
          review_reason: 'checker_unsure',
          status: 'rejected',
          action_hash: 'hash-a',
          sealed: 'sealed-a',
          evidence: '{"quote":"Plays cello"}',
          origin: 'task',
          source: 'untrusted',
          task_id: 'task-a',
          thread: 'thread-a',
          cap_group: 'group-a',
          checks: '{"pin":"review"}',
          model: 'model-a',
          new_subject: null,
          notice_key: 'notice-a',
          created_sequence: 1,
          created_at: 1_767_225_600_000,
          lapse_at: 1_767_830_400_000,
          resolved_sequence: 2,
          kind: 'preference',
          subject: 'shared',
          sealed_labels: null,
          target_revision: null,
          is_label_only: 0,
        },
      ],
      broken: [],
    },
  },
  {
    version: 33,
    migration: actionCancelMigration,
    schema: nixieSchema,
    writeRows: async (db: Kysely<unknown>) => {
      await sql`insert into records (sequence, recorded_at, kind, snapshot_hash, payload)
        values (1, 1767225600000, 'task.created', 'snapshot-a', '{}'),
          (2, 1767225600000, 'action.queued', 'snapshot-a', '{}'),
          (3, 1767225600000, 'action.outcome', 'snapshot-a', '{}')`.execute(db);

      await sql`insert into tasks (task_id, is_conversation, state, read_cursor, last_inbox_sequence,
        committed_steps, step_errors, claimable_at, created_sequence, updated_sequence)
        values ('k3v8n2p6wd', 0, 'waiting', 1, 1, 1, 0, 0, 1, 1)`.execute(db);

      await sql`insert into actions (action_id, task_id, step_key, action_hash, tool, status,
        attempt_count, attempt_open, next_attempt_at, reason, queued_sequence, outcome_sequence,
        updated_sequence)
        values
          ('5e0b2c4a-81f7-4d3e-9a6c-0f2d7b1e8c35', 'k3v8n2p6wd', 'k3v8n2p6wd:1', 'hash-a', 'send',
            'pending', 0, 0, 1767225600000, null, 2, null, 2),
          ('a1d7e3f9-26c4-4b8a-b05e-7c9f1d2a6e40', 'k3v8n2p6wd', 'k3v8n2p6wd:1', 'hash-b', 'send',
            'done', 1, 0, 1767225600000, null, 2, 3, 3),
          ('c8f4a0b6-3d92-4e17-8b5a-61e0f7c2d9a4', 'k3v8n2p6wd', 'k3v8n2p6wd:1', 'hash-c', 'send',
            'failed', 1, 0, 1767225600000, 'refused', 2, 3, 3),
          ('e2b9d5f1-7a03-4c6e-92d8-4f1a8b3c0e57', 'k3v8n2p6wd', 'k3v8n2p6wd:1', 'hash-d', 'send',
            'unknown', 1, 0, 1767225600000, 'ambiguous', 2, 3, 3)`.execute(db);
    },
    read: async (db: Kysely<unknown>) => {
      const actions = await sql`select action_id, status, attempt_count, reason, outcome_sequence,
        updated_sequence, cancelled_sequence from actions order by action_hash`.execute(db);

      const indexes = await sql`select name, sql from sqlite_schema
        where type = 'index' and tbl_name = 'actions' and sql is not null order by name`.execute(
        db,
      );

      const foreignKeys = await sql`select "table", "from", "to"
        from pragma_foreign_key_list('actions') order by "from"`.execute(db);

      return { actions: actions.rows, indexes: indexes.rows, foreignKeys: foreignKeys.rows };
    },
    expected: {
      actions: [
        {
          action_id: '5e0b2c4a-81f7-4d3e-9a6c-0f2d7b1e8c35',
          status: 'pending',
          attempt_count: 0,
          reason: null,
          outcome_sequence: null,
          updated_sequence: 2,
          cancelled_sequence: null,
        },
        {
          action_id: 'a1d7e3f9-26c4-4b8a-b05e-7c9f1d2a6e40',
          status: 'done',
          attempt_count: 1,
          reason: null,
          outcome_sequence: 3,
          updated_sequence: 3,
          cancelled_sequence: null,
        },
        {
          action_id: 'c8f4a0b6-3d92-4e17-8b5a-61e0f7c2d9a4',
          status: 'failed',
          attempt_count: 1,
          reason: 'refused',
          outcome_sequence: 3,
          updated_sequence: 3,
          cancelled_sequence: null,
        },
        {
          action_id: 'e2b9d5f1-7a03-4c6e-92d8-4f1a8b3c0e57',
          status: 'unknown',
          attempt_count: 1,
          reason: 'ambiguous',
          outcome_sequence: 3,
          updated_sequence: 3,
          cancelled_sequence: null,
        },
      ],
      indexes: [
        {
          name: 'actions_by_hash',
          sql: 'CREATE INDEX actions_by_hash on actions (task_id, action_hash)',
        },
        {
          name: 'actions_by_short_id',
          sql: 'CREATE UNIQUE INDEX actions_by_short_id\n      on actions (short_id) where short_id is not null',
        },
        {
          name: 'actions_by_status',
          sql: 'CREATE INDEX actions_by_status on actions (status, next_attempt_at)',
        },
      ],
      foreignKeys: [
        { table: 'records', from: 'cancelled_sequence', to: 'sequence' },
        { table: 'records', from: 'outcome_sequence', to: 'sequence' },
        { table: 'records', from: 'queued_sequence', to: 'sequence' },
        { table: 'tasks', from: 'task_id', to: 'task_id' },
        { table: 'records', from: 'updated_sequence', to: 'sequence' },
      ],
    },
  },
  {
    version: 37,
    migration: webFetchPagesMigration,
    schema: nixieSchema,
    writeRows: async (db: Kysely<unknown>) => {
      await sql`insert into web_fetch_links (session_key, number, url, thread)
        values ('session-a', 1, 'https://harbour.test/ferries', 'conversation')`.execute(db);
    },
    read: async (db: Kysely<unknown>) => {
      await sql`insert into web_fetch_pages (session_key, page_id, thread, url, status, content_type,
        is_truncated, blocked, parts, bytes, stored_at)
        values ('session-a', 'qx7f2m9kpa', 'conversation', 'https://harbour.test/ferries', 200,
          'text/html', 0, null, '["Ferries leave at nine."]', 23, 1767225600000)`.execute(db);

      const links = await sql`select url from web_fetch_links`.execute(db);
      const pages = await sql`select * from web_fetch_pages`.execute(db);

      return { links: links.rows, pages: pages.rows };
    },
    expected: {
      links: [{ url: 'https://harbour.test/ferries' }],
      pages: [
        {
          session_key: 'session-a',
          page_id: 'qx7f2m9kpa',
          thread: 'conversation',
          url: 'https://harbour.test/ferries',
          fetch_url: null,
          status: 200,
          content_type: 'text/html',
          is_truncated: 0,
          blocked: null,
          parts: '["Ferries leave at nine."]',
          bytes: 23,
          stored_at: 1_767_225_600_000,
        },
      ],
    },
  },
])('it keeps what migration $version holds through every later migration', async (row) => {
  const ctx = await setupTest();
  const testDB = await ctx.openBefore(row.migration);

  await row.writeRows(testDB.db);

  await runMigrations(testDB.db, { schema: row.schema, copyDir: testDB.directory });

  const held: unknown = await row.read(testDB.db);

  expect(held).toStrictEqual(row.expected);
});
