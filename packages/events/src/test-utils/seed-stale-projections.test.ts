import { expect, test } from 'bun:test';
import type { Sql, SqlValue, Store } from '@heynixie/storage';
import { seedStaleProjections } from './seed-stale-projections.ts';

// A store that records each statement, since this package cannot open SQLite. The testbed checks
// the rebuild the cleared ledger causes on a real store.
function setupTest() {
  const statements: { text: string; params: SqlValue[] }[] = [];

  const sql: Sql = {
    run: (text, ...params) => {
      statements.push({ text, params });

      return { changes: 0 };
    },
    get: () => ({}),
    all: () => [],
    savepoint: (work) => work(sql),
  };

  const store: Store = {
    transaction: (work) => work(sql),
    readCatalog: () => [],
    writeLedger: (ledgerSql, text, ...params) => ledgerSql.run(text, ...params),
    scrub: () => {},
    close: () => {},
  };

  return { store, statements };
}

test('it clears every projection ledger row in one transaction', () => {
  const ctx = setupTest();

  seedStaleProjections(ctx.store);

  expect(ctx.statements).toStrictEqual([{ text: 'DELETE FROM events_projections', params: [] }]);
});
