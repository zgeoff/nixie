import { Database } from 'bun:sqlite';
import { expect, onTestFinished, test } from 'bun:test';
import { join } from 'node:path';
import { createTempDir } from '@zgeoff/testing/fs';
import { openExclusiveHolder } from './open-exclusive-holder.ts';

function setupTest() {
  const path = join(createTempDir('exclusive-holder').path, 'store.db');

  const other = new Database(path);

  other.run('PRAGMA journal_mode = WAL');
  other.run('CREATE TABLE demo_items (label TEXT)');
  other.close();

  return {
    path,
    readCount: () => {
      const reader = new Database(path);

      try {
        return reader.query('SELECT count(*) AS count FROM demo_items').get();
      } finally {
        reader.close();
      }
    },
  };
}

test('it keeps another connection from reading a store with a write-ahead log', () => {
  const ctx = setupTest();
  const holder = openExclusiveHolder(ctx.path);

  onTestFinished(holder.close);

  expect(ctx.readCount).toThrow(expect.objectContaining({ code: 'SQLITE_BUSY' }));
});

test('it lets another connection read once it closes', () => {
  const ctx = setupTest();

  openExclusiveHolder(ctx.path).close();

  expect(ctx.readCount()).toStrictEqual({ count: 0 });
});
