import { expect, test } from 'bun:test';
import type { Kysely } from 'kysely';
import { sql } from 'kysely';
import { createTestStore } from '../test-utils/create-test-store.ts';
import { migrationRunnerCases } from '../test-utils/migration-runner-cases.ts';

test.each(migrationRunnerCases)('#runMigrations $name', (runnerCase) =>
  runnerCase.run((setup) =>
    createTestStore(setup.owners, { onCommitHookError: setup.onCommitHookError }),
  ),
);

test.each([
  {
    dryRun: 'needs a row it cannot read',
    up: async (db: Kysely<unknown>) => {
      await db
        .$extendTables<{ alpha_items: { id: string } }>()
        .selectFrom('alpha_items')
        .select('id')
        .executeTakeFirstOrThrow();
    },
    detail: 'backfill: no result',
  },
  {
    dryRun: 'compiles to a fresh ID on each run',
    up: async (db: Kysely<unknown>) => {
      await sql`insert into alpha_items (id) values (${crypto.randomUUID()})`.execute(db);
    },
    detail:
      'backfill: up compiles to different SQL or parameters on each run; pass fixed values, never a fresh ID or the time',
  },
])('#runMigrations refuses a migration whose dry run $dryRun', async (row) => {
  const store = await createTestStore([]);

  const result = await store.runMigrations(
    [{ name: 'alpha', migrations: [{ name: 'backfill', up: row.up }] }],
    1000,
  );

  expect(result).toStrictEqual({
    kind: 'refused',
    reason: 'revision-failed',
    owner: 'alpha',
    detail: row.detail,
  });
});

test.each([
  ['a new store', 0, 0],
  ['a store that ran the first of two', 1, 1],
  ['a store that ran every migration', 2, 0],
])('#readPendingCount counts what %s still has to run', async (_name, ranCount, pending) => {
  const migrations = ['one', 'two'].map((name) => ({
    name,
    up: (db: Kysely<unknown>) =>
      db.schema.createTable(`alpha_${name}`).addColumn('id', 'text').execute(),
  }));

  const store = await createTestStore([]);

  await store.runMigrations([{ name: 'alpha', migrations: migrations.slice(0, ranCount) }], 1000);

  const count = await store.readPendingMigrations([{ name: 'alpha', migrations }]);

  expect(count).toBe(pending);
});
