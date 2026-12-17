import { expect } from 'bun:test';
import { sql } from 'kysely';
import invariant from 'tiny-invariant';
import { transactionStates } from '../transaction-states.ts';
import type { Migration, OwnerSchema } from '../types.ts';
import { readTestCatalog } from './read-test-catalog.ts';
import type { OpenTestStore, StoreCase } from './types.ts';

// The migration runner's guarantees, run against a real engine so rollback is proven on it.
export const migrationRunnerCases: readonly StoreCase[] = [
  {
    name: "it applies every owner's migrations in order and reports them",
    run: async (openStore) => {
      const ctx = await setupTest(openStore);

      const result = await ctx.migrate([
        {
          name: 'alpha',
          migrations: [
            {
              name: 'create-items',
              up: (db) =>
                db.schema
                  .createTable('alpha_items')
                  .addColumn('id', 'text', (column) => column.primaryKey())
                  .execute(),
            },
            {
              name: 'add-label',
              up: (db) => db.schema.alterTable('alpha_items').addColumn('label', 'text').execute(),
            },
          ],
        },
        {
          name: 'beta',
          migrations: [
            {
              name: 'create-notes',
              up: (db) =>
                db.schema
                  .createTable('beta_notes')
                  .addColumn('id', 'text', (column) => column.primaryKey())
                  .execute(),
            },
          ],
        },
      ]);

      expect(result).toStrictEqual({
        kind: 'migrated',
        applied: [
          { owner: 'alpha', name: 'create-items' },
          { owner: 'alpha', name: 'add-label' },
          { owner: 'beta', name: 'create-notes' },
        ],
        dormant: [],
      });
    },
  },

  {
    name: 'it applies nothing when every declared migration is already recorded',
    run: async (openStore) => {
      const ctx = await setupTest(openStore);

      const owners = [
        {
          name: 'alpha',
          migrations: [
            {
              name: 'create-items',
              up: (db) => db.schema.createTable('alpha_items').addColumn('id', 'text').execute(),
            } satisfies Migration,
          ],
        },
      ];

      await ctx.migrate(owners);

      const migrated = await ctx.migrate(owners);

      expect(migrated).toStrictEqual({
        kind: 'migrated',
        applied: [],
        dormant: [],
      });
    },
  },

  {
    name: 'it applies only a migration added after the last run',
    run: async (openStore) => {
      const ctx = await setupTest(openStore);

      const first: Migration = {
        name: 'create-items',
        up: (db) => db.schema.createTable('alpha_items').addColumn('id', 'text').execute(),
      };

      await ctx.migrate([{ name: 'alpha', migrations: [first] }]);

      const result = await ctx.migrate([
        {
          name: 'alpha',
          migrations: [
            first,
            {
              name: 'add-label',
              up: (db) => db.schema.alterTable('alpha_items').addColumn('label', 'text').execute(),
            },
          ],
        },
      ]);

      expect(result).toStrictEqual({
        kind: 'migrated',
        applied: [{ owner: 'alpha', name: 'add-label' }],
        dormant: [],
      });
    },
  },

  {
    name: "it leaves a fresh database empty when a later owner's migration fails",
    run: async (openStore) => {
      const ctx = await setupTest(openStore);

      const result = await ctx.migrate([
        {
          name: 'alpha',
          migrations: [
            {
              name: 'create-items',
              up: (db) => db.schema.createTable('alpha_items').addColumn('id', 'text').execute(),
            },
          ],
        },
        {
          name: 'beta',
          migrations: [
            {
              name: 'broken',
              up: async (db) => {
                await db.schema.createTable('beta_notes').addColumn('id', 'text').execute();
                await sql`select id from beta_missing`.execute(db);
              },
            },
          ],
        },
      ]);

      expect(result).toStrictEqual({
        kind: 'refused',
        reason: 'revision-failed',
        owner: 'beta',
        detail: expect.stringContaining('broken: no such table: beta_missing'),
      });

      const catalog = await ctx.readCatalog();

      expect(catalog).toStrictEqual([]);
    },
  },

  {
    name: 'it leaves an existing database and its ledger as they were when a migration fails',
    run: async (openStore) => {
      const ctx = await setupTest(openStore);

      const first: Migration = {
        name: 'create-items',
        up: (db) => db.schema.createTable('alpha_items').addColumn('id', 'text').execute(),
      };

      await ctx.migrate([{ name: 'alpha', migrations: [first] }]);

      const before = { catalog: await ctx.readCatalog(), ledger: await ctx.readLedger() };

      await ctx.migrate([
        {
          name: 'alpha',
          migrations: [
            first,
            {
              name: 'add-and-fail',
              up: async (db) => {
                await db.schema.alterTable('alpha_items').addColumn('label', 'text').execute();
                await db.schema.alterTable('alpha_missing').addColumn('label', 'text').execute();
              },
            },
          ],
        },
      ]);

      expect({ catalog: await ctx.readCatalog(), ledger: await ctx.readLedger() }).toStrictEqual(
        before,
      );
    },
  },

  ...[
    { reach: 'commits early', statement: 'commit' },
    { reach: 'opens a savepoint of its own', statement: 'savepoint alpha_mine' },
    {
      reach: 'holds two statements in one',
      statement: 'create table alpha_a (id text); create table alpha_b (id text)',
    },
    { reach: 'creates a temporary table', statement: 'create temp table alpha_scratch (id text)' },
    {
      reach: 'creates a virtual table',
      statement: 'create virtual table alpha_search using fts5(body)',
    },
    { reach: 'sets a pragma', statement: 'pragma secure_delete = off' },
    { reach: 'writes the ledger', statement: 'delete from storage_revisions' },
  ].map((row): StoreCase => ({
    name: `it refuses a migration that ${row.reach}, and keeps nothing it wrote`,
    run: async (openStore) => {
      const ctx = await setupTest(openStore);

      const result = await ctx.migrate([
        {
          name: 'alpha',
          migrations: [
            {
              name: 'reach-out',
              up: async (db) => {
                await db.schema.createTable('alpha_items').addColumn('id', 'text').execute();
                await sql.raw(row.statement).execute(db);
              },
            },
          ],
        },
      ]);

      expect({ result, catalog: await ctx.readCatalog() }).toMatchObject({
        result: { kind: 'refused', reason: 'revision-failed', owner: 'alpha' },
        catalog: [],
      });
    },
  })),

  ...[
    { reach: 'creates a table outside its prefix', statement: 'create table items (id text)' },
    {
      reach: 'creates a table in another owner prefix',
      statement: 'create table beta_items (id text)',
    },
    {
      reach: 'alters another owner table',
      statement: 'alter table beta_notes add column stolen text',
    },
    { reach: 'drops another owner table', statement: 'drop table beta_notes' },
    {
      reach: 'indexes another owner table under its own prefix',
      statement: 'create index alpha_peek on beta_notes (id)',
    },
    {
      reach: 'adds a trigger to another owner table',
      statement: 'create trigger alpha_spy after insert on beta_notes begin select 1; end',
    },
  ].map((row): StoreCase => ({
    name: `it refuses a migration that ${row.reach}, and keeps nothing it wrote`,
    run: async (openStore) => {
      const ctx = await setupTest(openStore);

      const notes: OwnerSchema = {
        name: 'beta',
        migrations: [
          {
            name: 'create-notes',
            up: (db) => db.schema.createTable('beta_notes').addColumn('id', 'text').execute(),
          },
        ],
      };

      await ctx.migrate([notes]);

      const before = await ctx.readCatalog();

      const result = await ctx.migrate([
        notes,
        {
          name: 'alpha',
          migrations: [
            {
              name: 'reach-out',
              up: async (db) => {
                await sql.raw(row.statement).execute(db);
              },
            },
          ],
        },
      ]);

      expect({ result, catalog: await ctx.readCatalog() }).toMatchObject({
        result: { kind: 'refused', reason: 'foreign-schema-change', owner: 'alpha' },
        catalog: before,
      });
    },
  })),

  {
    name: "it refuses a migration that drops and recreates another owner's table, and keeps that owner's rows",
    run: async (openStore) => {
      const ctx = await setupTest(openStore);

      const notes: OwnerSchema = {
        name: 'beta',
        migrations: [
          {
            name: 'create-notes',
            up: async (db) => {
              await db.schema.createTable('beta_notes').addColumn('id', 'text').execute();

              await db
                .$extendTables<{ beta_notes: { id: string } }>()
                .insertInto('beta_notes')
                .values({ id: 'note-1' })
                .execute();
            },
          },
        ],
      };

      await ctx.migrate([notes]);

      const result = await ctx.migrate([
        notes,
        {
          name: 'alpha',
          migrations: [
            {
              name: 'reset-notes',
              up: async (db) => {
                await db.schema.dropTable('beta_notes').execute();
                await db.schema.createTable('beta_notes').addColumn('id', 'text').execute();
              },
            },
          ],
        },
      ]);

      expect({ result, rows: await ctx.readRows('beta_notes') }).toMatchObject({
        result: { kind: 'refused', reason: 'foreign-schema-change', owner: 'alpha' },
        rows: [{ id: 'note-1' }],
      });
    },
  },

  {
    name: 'it refuses an applied migration whose SQL changed',
    run: async (openStore) => {
      const ctx = await setupTest(openStore);

      await ctx.migrate([
        {
          name: 'alpha',
          migrations: [
            {
              name: 'create-items',
              up: (db) => db.schema.createTable('alpha_items').addColumn('id', 'text').execute(),
            },
          ],
        },
      ]);

      const result = await ctx.migrate([
        {
          name: 'alpha',
          migrations: [
            {
              name: 'create-items',
              up: (db) =>
                db.schema
                  .createTable('alpha_items')
                  .addColumn('id', 'text')
                  .addColumn('label', 'text')
                  .execute(),
            },
          ],
        },
      ]);

      expect(result).toMatchObject({ kind: 'refused', reason: 'edited-revision', owner: 'alpha' });
    },
  },

  {
    name: 'it refuses a database that recorded more migrations than the build declares',
    run: async (openStore) => {
      const ctx = await setupTest(openStore);

      const first: Migration = {
        name: 'create-items',
        up: (db) => db.schema.createTable('alpha_items').addColumn('id', 'text').execute(),
      };

      await ctx.migrate([
        {
          name: 'alpha',
          migrations: [
            first,
            {
              name: 'add-label',
              up: (db) => db.schema.alterTable('alpha_items').addColumn('label', 'text').execute(),
            },
          ],
        },
      ]);

      const result = await ctx.migrate([{ name: 'alpha', migrations: [first] }]);

      expect(result).toMatchObject({ kind: 'refused', reason: 'database-ahead', owner: 'alpha' });
    },
  },

  {
    name: 'it reports an owner the build leaves out as dormant and keeps its data',
    run: async (openStore) => {
      const ctx = await setupTest(openStore);

      const alpha: OwnerSchema = {
        name: 'alpha',
        migrations: [
          {
            name: 'create-items',
            up: (db) => db.schema.createTable('alpha_items').addColumn('id', 'text').execute(),
          },
        ],
      };

      await ctx.migrate([
        alpha,
        {
          name: 'beta',
          migrations: [
            {
              name: 'create-notes',
              up: async (db) => {
                await db.schema.createTable('beta_notes').addColumn('id', 'text').execute();

                await db
                  .$extendTables<{ beta_notes: { id: string } }>()
                  .insertInto('beta_notes')
                  .values({ id: 'note-1' })
                  .execute();
              },
            },
          ],
        },
      ]);

      const result = await ctx.migrate([alpha]);

      expect({ result, rows: await ctx.readRows('beta_notes') }).toStrictEqual({
        result: { kind: 'migrated', applied: [], dormant: ['beta'] },
        rows: [{ id: 'note-1' }],
      });
    },
  },

  {
    name: 'it records each applied migration with the time it was given',
    run: async (openStore) => {
      const ctx = await setupTest(openStore);

      await ctx.migrate(
        [
          {
            name: 'alpha',
            migrations: [
              {
                name: 'create-items',
                up: (db) => db.schema.createTable('alpha_items').addColumn('id', 'text').execute(),
              },
            ],
          },
        ],
        1_765_000_000_000,
      );

      const ledger = await ctx.readLedger();

      expect(ledger).toStrictEqual([
        {
          owner: 'alpha',
          position: 0,
          name: 'create-items',
          checksum: expect.any(String),
          applied_at_ms: 1_765_000_000_000,
        },
      ]);
    },
  },

  {
    name: 'it returns a refusal, and keeps nothing, when a migration leaves a broken foreign key',
    run: async (openStore) => {
      const ctx = await setupTest(openStore);

      const result = await ctx.migrate([
        {
          name: 'alpha',
          migrations: [
            {
              name: 'orphan',
              up: async (db) => {
                await db.schema
                  .createTable('alpha_lists')
                  .addColumn('id', 'integer', (column) => column.primaryKey())
                  .execute();

                await db.schema
                  .createTable('alpha_entries')
                  .addColumn('list_id', 'integer', (column) => column.references('alpha_lists.id'))
                  .execute();

                await db
                  .$extendTables<{ alpha_entries: { list_id: number } }>()
                  .insertInto('alpha_entries')
                  .values({ list_id: 1 })
                  .execute();
              },
            },
          ],
        },
      ]);

      expect({ result, catalog: await ctx.readCatalog() }).toMatchObject({
        result: { kind: 'refused', reason: 'commit-failed', owner: 'alpha' },
        catalog: [],
      });
    },
  },
];

async function setupTest(openStore: OpenTestStore) {
  const store = await openStore({
    owners: [],
    onCommitHookError: (error) => {
      throw error;
    },
  });

  const readRows = (table: string) =>
    store.withReadTransaction(async (tx) => {
      const state = transactionStates.get(tx);

      invariant(state !== undefined, 'the store handed out a transaction it does not know');

      const result = await sql`select * from ${sql.table(table)}`.execute(state.transaction);

      return result.rows;
    });

  return {
    migrate: (owners: readonly OwnerSchema[], atMs = 1000) => store.runMigrations(owners, atMs),
    readCatalog: async () => {
      const catalog = await readTestCatalog(store);

      return catalog.map((entry) => `${entry.type} ${entry.name}: ${entry.definition}`);
    },
    readRows,
    readLedger: () => readRows('storage_revisions'),
  };
}
