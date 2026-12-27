import { expect, test } from 'bun:test';
import type { Kysely } from 'kysely';
import { sql } from 'kysely';
import { createTestStore } from '../test-utils/create-test-store.ts';
import { demoOwner } from '../test-utils/demo-owner.ts';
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
      dormant: [],
      applied: [
        { owner: 'orchard', name: 'create-items' },
        { owner: 'shed', name: 'create-items' },
      ],
    },
    checks: 3,
  });
});

test.each([
  { method: 'readMigrations', expected: { ran: 2, pending: 0, refusal: null } },
  { method: 'runMigrations', expected: { kind: 'migrated', applied: [], dormant: [] } },
] as const)('it skips schema scans in $method for two recorded owners', async (row) => {
  const ctx = setupTest();

  const store = await createTestStore(ctx.owners);

  const queries = store.recordStatements();

  const result = await store[row.method](ctx.owners, 2000);

  expect({
    result,
    scans: queries.filter(
      (query) => query.sql.includes('from sqlite_schema') && !query.sql.includes('where name ='),
    ),
  }).toStrictEqual({
    result: row.expected,
    scans: [],
  });
});

test.each([
  {
    method: 'readMigrations',
    expected: {
      ran: 1,
      pending: 0,
      refusal: expect.objectContaining({ kind: 'refused', reason: 'reserved-owner' }),
    },
  },
  {
    method: 'runMigrations',
    expected: expect.objectContaining({ kind: 'refused', reason: 'reserved-owner' }),
  },
] as const)('it refuses a reserved owner in $method without scanning schema names', async (row) => {
  const store = await createTestStore([demoOwner]);

  const queries = store.recordStatements();

  const result = await store[row.method]([{ name: 'sqlite', migrations: [] }], 2000);

  expect({
    result,
    scans: queries.filter(
      (query) => query.sql.includes('from sqlite_schema') && !query.sql.includes('where name ='),
    ),
  }).toStrictEqual({
    result: row.expected,
    scans: [],
  });
});
