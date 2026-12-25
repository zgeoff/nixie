import { expect, test } from 'bun:test';
import type { Kysely } from 'kysely';
import { sql } from 'kysely';
import { readDeclaredRevision } from './read-declared-revision.ts';

test('it collects the SQL a migration compiles to without running it', async () => {
  const migration = {
    name: 'create-items',
    up: async (db: Kysely<unknown>) => {
      await db.schema.createTable('alpha_items').addColumn('id', 'text').execute();
      await db.schema.createIndex('alpha_items_id').on('alpha_items').column('id').execute();
    },
  };

  const revision = await readDeclaredRevision(migration);

  expect(revision).toStrictEqual({
    migration,
    checksum: expect.stringMatching(/^[0-9a-f]{64}$/u),
    statements: [
      'create table "alpha_items" ("id" text)',
      'create index "alpha_items_id" on "alpha_items" ("id")',
    ],
  });
});

test('it runs a migration it has read before no further time', async () => {
  const runs: string[] = [];

  const migration = {
    name: 'create-items',
    up: async (db: Kysely<unknown>) => {
      runs.push('create-items');

      await db.schema.createTable('alpha_items').addColumn('id', 'text').execute();
    },
  };

  const first = await readDeclaredRevision(migration);
  const second = await readDeclaredRevision(migration);

  expect({ second, runs }).toStrictEqual({
    second: first,
    runs: ['create-items', 'create-items'],
  });
});

test.each([
  ['a renamed migration', { name: 'make-items', value: 'kettle' }],
  ['a changed parameter', { name: 'seed-items', value: 'teapot' }],
])('it changes the checksum for %s', async (_case, edited) => {
  const original = await readDeclaredRevision({
    name: 'seed-items',
    up: async (db) => {
      await sql`insert into alpha_items (label) values (${'kettle'})`.execute(db);
    },
  });

  const changed = await readDeclaredRevision({
    name: edited.name,
    up: async (db) => {
      await sql`insert into alpha_items (label) values (${edited.value})`.execute(db);
    },
  });

  expect(changed.checksum).not.toBe(original.checksum);
});

test('it keeps the checksum for the same SQL from a rewritten migration', async () => {
  const builder = await readDeclaredRevision({
    name: 'create-items',
    up: (db) => db.schema.createTable('alpha_items').addColumn('id', 'text').execute(),
  });

  const raw = await readDeclaredRevision({
    name: 'create-items',
    up: async (db) => {
      await sql.raw('create table "alpha_items" ("id" text)').execute(db);
    },
  });

  expect(raw.checksum).toBe(builder.checksum);
});

test('it refuses a migration that compiles to new parameters on each run', async () => {
  const reading = readDeclaredRevision({
    name: 'seed-items',
    up: async (db) => {
      await sql`insert into alpha_items (id) values (${crypto.randomUUID()})`.execute(db);
    },
  });

  await expect(reading).rejects.toThrow('up compiles to different SQL or parameters on each run');
});

// The checksum of a released migration must not move when Kysely is updated, or every store
// refuses to open with edited-revision. Update this value only with a plan for applied stores.
test('it keeps the checksum of a fixed migration across Kysely updates', async () => {
  const revision = await readDeclaredRevision({
    name: 'create-items',
    up: async (db) => {
      await db.schema
        .createTable('alpha_items')
        .addColumn('id', 'text', (column) => column.primaryKey())
        .addColumn('label', 'text', (column) => column.notNull().defaultTo('none'))
        .execute();

      await db.schema.createIndex('alpha_items_label').on('alpha_items').column('label').execute();

      await db
        .$extendTables<{ alpha_items: { id: string; label: string } }>()
        .insertInto('alpha_items')
        .values({ id: 'item-1', label: 'kettle' })
        .execute();
    },
  });

  expect(revision.checksum).toBe(
    '127b02b321375cfe6c575337f9101a64130f0954012dceca17ead2fe998d1c74',
  );
});
