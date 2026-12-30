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

function setupTest() {
  const owners = ['orchard', 'shed'].map((name) => ({
    name,
    migrations: [
      {
        name: 'create-items',
        up: (db: Kysely<unknown>) =>
          db.schema.createTable(`${name}_items`).addColumn('id', 'text').execute(),
      },
    ],
  }));

  return { owners };
}

test('it compares each migration with the last schema', async () => {
  const store = await createTestStore([]);

  const ctx = setupTest();
  const first = store.recordStatements();

  const installed = await store.runMigrations(ctx.owners, 1000);

  expect({
    installed,
    checks: first.filter((query) => query.sql.includes('tbl_name')).length,
  }).toStrictEqual({
    installed: {
      kind: 'migrated',
      applied: [
        { owner: 'orchard', name: 'create-items' },
        { owner: 'shed', name: 'create-items' },
      ],
    },
    checks: 3,
  });
});
