import { expect, test } from 'bun:test';
import type { Sql, SqlValue, Store } from '@heynixie/storage';
import { seedDamagedAttachment } from './seed-damaged-attachment.ts';

// A store that records each write and holds one attachment, since this package cannot open SQLite.
// The code testbed checks what a read of the damaged attachment does.
function setupTest() {
  const statements: { text: string; params: SqlValue[] }[] = [];

  const sql: Sql = {
    run: (text, ...params) => {
      statements.push({ text, params });

      return { changes: 1 };
    },
    get: () => ({ content: new Uint8Array([7, 8, 9]) }),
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

test('it flips the last bit of the attachment, and changes nothing else', () => {
  const ctx = setupTest();

  seedDamagedAttachment(ctx.store, 'x-1');

  expect(ctx.statements).toStrictEqual([
    {
      text: 'UPDATE events_attachments SET content = ? WHERE attachment_id = ?',
      params: [new Uint8Array([7, 8, 8]), 'x-1'],
    },
  ]);
});
