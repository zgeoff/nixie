import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openBusyReader } from './open-busy-reader.ts';
import { openTestStore } from './open-test-store.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'open-busy-reader-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const path = join(folder, 'store.db');
  const store = openTestStore(path);

  onTestFinished(() => {
    store.close();
  });

  store.transaction((sql) => {
    sql.run('CREATE TABLE demo_items (id TEXT PRIMARY KEY)');
    sql.run('INSERT INTO demo_items (id) VALUES (?)', 'item-1');
  });

  return { path, store };
}

test('it makes scrub throw while the reader is held', () => {
  const ctx = setupTest();
  const reader = openBusyReader(ctx.path);

  onTestFinished(() => {
    reader.release();
  });

  ctx.store.transaction((sql) => sql.run('DELETE FROM demo_items'));

  expect(() => {
    ctx.store.scrub();
  }).toThrow('a reader kept the write-ahead log from being cleared');
});

test('it lets scrub succeed after release', () => {
  const ctx = setupTest();
  const reader = openBusyReader(ctx.path);

  ctx.store.transaction((sql) => sql.run('DELETE FROM demo_items'));
  reader.release();

  expect(() => {
    ctx.store.scrub();
  }).not.toThrow();
});
