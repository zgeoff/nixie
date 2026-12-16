import { expect, test } from 'bun:test';
import type { Sql, SqlValue, Store } from '@heynixie/storage';
import { seedErasedFlag } from './seed-erased-flag.ts';

// A store that records each write, since this package cannot open SQLite. The testbed checks what a
// read of the damaged log does.
function setupTest() {
  const statements: { text: string; params: SqlValue[] }[] = [];

  const sql: Sql = {
    run: (text, ...params) => {
      statements.push({ text, params });

      return { changes: 1 };
    },
    get: () => ({}),
    all: () => [],
    savepoint: (work) => work(sql),
  };

  const store: Store = {
    transaction: (work) => work(sql),
    readCatalog: () => [],
    scrub: () => {},
    close: () => {},
  };

  return { store, statements };
}

test('it runs its damaging statements in one transaction', () => {
  const ctx = setupTest();

  seedErasedFlag(ctx.store, 'x-1');

  expect(ctx.statements).toStrictEqual([
    { text: 'PRAGMA ignore_check_constraints = ON', params: [] },
    {
      text: 'UPDATE events_log SET erased = 1, erased_at_ms = 1 WHERE event_id = ?',
      params: ['x-1'],
    },
    { text: 'PRAGMA ignore_check_constraints = OFF', params: [] },
  ]);
});
