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
    writeLedger: (ledgerSql, text, ...params) => ledgerSql.run(text, ...params),
    scrub: () => {},
    close: () => {},
  };

  return { store, statements };
}

test('it marks the event erased and leaves its attachment rows', () => {
  const ctx = setupTest();

  seedErasedFlag(ctx.store, 'x-1');

  expect(ctx.statements).toStrictEqual([
    {
      text: 'UPDATE events_log SET key_id = NULL, payload = NULL, erased = 1, erased_at_ms = 1, attachment_count = 0 WHERE event_id = ?',
      params: ['x-1'],
    },
  ]);
});
