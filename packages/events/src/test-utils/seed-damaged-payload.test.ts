import { expect, test } from 'bun:test';
import type { Sql, SqlRow, SqlValue, Store } from '@heynixie/storage';
import { seedDamagedPayload } from './seed-damaged-payload.ts';

// A store that answers one payload read and records each write, since this package cannot open
// SQLite. The testbed checks that a real damaged payload fails to open.
function setupTest(stored: SqlRow) {
  const statements: { text: string; params: SqlValue[] }[] = [];

  const sql: Sql = {
    run: (text, ...params) => {
      statements.push({ text, params });

      return { changes: 1 };
    },
    get: () => stored,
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

test('it rewrites the payload with its last bit flipped', () => {
  const ctx = setupTest({ payload: new Uint8Array([7, 8, 9]) });

  seedDamagedPayload(ctx.store, 'e-1');

  expect(ctx.statements).toStrictEqual([
    {
      text: 'UPDATE events_log SET payload = ? WHERE event_id = ?',
      params: [new Uint8Array([7, 8, 8]), 'e-1'],
    },
  ]);
});

test.each([
  ['an erased event', { payload: null }],
  ['an empty payload', { payload: new Uint8Array() }],
])('it refuses to damage %s', (_name, stored) => {
  const ctx = setupTest(stored);

  expect(() => {
    seedDamagedPayload(ctx.store, 'e-1');
  }).toThrow('has no sealed payload to damage');
});
