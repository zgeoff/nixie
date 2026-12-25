import { Database } from 'bun:sqlite';
import { expect, onTestFinished, test } from 'bun:test';
import { join } from 'node:path';
import { createTempDir } from '@zgeoff/testing/fs';
import { openLockHolder } from './open-lock-holder.ts';

function setupTest() {
  const path = join(createTempDir('lock-holder').path, 'store.db');

  const run = (sql: string) => {
    const other = new Database(path);

    try {
      return other.query(sql).all();
    } finally {
      other.close();
    }
  };

  run('PRAGMA journal_mode = WAL');
  run('CREATE TABLE demo_items (label TEXT)');

  return {
    path,
    readLabels: () => run('SELECT label FROM demo_items'),
    writeLabel: () => run("INSERT INTO demo_items VALUES ('kettle')"),
  };
}

test('it keeps another connection from reading while it locks the whole store', () => {
  const ctx = setupTest();

  onTestFinished(openLockHolder(ctx.path, 'whole-store').close);

  expect(ctx.readLabels).toThrow(expect.objectContaining({ code: 'SQLITE_BUSY' }));
});

test('it keeps another connection from writing while it locks writes', () => {
  const ctx = setupTest();

  onTestFinished(openLockHolder(ctx.path, 'writes').close);

  expect(ctx.writeLabel).toThrow(expect.objectContaining({ code: 'SQLITE_BUSY' }));
});

test('it lets another connection read while it locks writes', () => {
  const ctx = setupTest();

  onTestFinished(openLockHolder(ctx.path, 'writes').close);

  expect(ctx.readLabels()).toStrictEqual([]);
});

test('it lets another connection read once it closes', () => {
  const ctx = setupTest();

  openLockHolder(ctx.path, 'whole-store').close();

  expect(ctx.readLabels()).toStrictEqual([]);
});
