import { Database } from 'bun:sqlite';
import { expect, onTestFinished, test } from 'bun:test';
import { join } from 'node:path';
import { createTempDir } from '@zgeoff/testing/fs';
import { writeDamagedPage } from './write-damaged-page.ts';

test('it damages the named table, and leaves the other tables to read', () => {
  const path = join(createTempDir('nixie-damaged-page').path, 'shed.db');

  const made = new Database(path);

  made.run('create table tools (name text)');
  made.run('create table seeds (name text)');
  made.run("insert into tools values ('spade')");
  made.run("insert into seeds values ('bean')");
  made.close();

  writeDamagedPage(path, 'tools');

  const db = new Database(path, { readonly: true });

  onTestFinished(() => {
    db.close();
  });

  expect(() => db.query('select name from tools').all()).toThrow('malformed');
  expect(db.query('select name from seeds').all()).toStrictEqual([{ name: 'bean' }]);
});
