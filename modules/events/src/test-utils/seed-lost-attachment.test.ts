import { expect, test } from 'bun:test';
import type { Sql, SqlValue, Store } from '@heynixie/storage';
import { seedLostAttachment } from './seed-lost-attachment.ts';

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

test('it runs its damaging statements in one transaction', () => {
  const ctx = setupTest();

  seedLostAttachment(ctx.store, 'x-1');

  expect(ctx.statements).toStrictEqual([
    { text: 'DELETE FROM events_attachments WHERE attachment_id = ?', params: ['x-1'] },
  ]);
});
