import { expect, test } from 'bun:test';
import type { Sql, SqlValue, Store } from '@heynixie/storage';
import { seedTextKey } from './seed-text-key.ts';

// A store that records each write, since this package cannot open SQLite. The testbed checks that a
// rebuild meeting the text payload names its event.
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

test('it replaces the wrapped data key of an event with text', () => {
  const ctx = setupTest();

  seedTextKey(ctx.store, 'e-1');

  expect(ctx.statements).toStrictEqual([
    {
      text: "UPDATE events_keys SET wrapped = 'not wrapped bytes' WHERE key_id = (SELECT key_id FROM events_log WHERE event_id = ?)",
      params: ['e-1'],
    },
  ]);
});
