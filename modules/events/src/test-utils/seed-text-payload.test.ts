import { expect, test } from 'bun:test';
import type { Sql, SqlValue, Store } from '@heynixie/storage';
import { seedTextPayload } from './seed-text-payload.ts';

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

test('it replaces the sealed payload of a present event with text', () => {
  const ctx = setupTest();

  seedTextPayload(ctx.store, 'e-1');

  expect(ctx.statements).toStrictEqual([
    {
      text: "UPDATE events_log SET payload = 'not sealed bytes' WHERE event_id = ? AND erased = 0",
      params: ['e-1'],
    },
  ]);
});
