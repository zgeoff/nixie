import { Database } from 'bun:sqlite';
import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readTableRows } from './read-table-rows.ts';

test('it reads every row of the table in key order', () => {
  const folder = mkdtempSync(join(tmpdir(), 'table-rows-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const path = join(folder, 'beds.db');

  const db = new Database(path);

  db.run('create table beds (id integer primary key, name text)');
  db.run("insert into beds values (2, 'south'), (1, 'north')");
  db.close();

  expect(readTableRows(path, 'beds')).toStrictEqual([
    { id: 1, name: 'north' },
    { id: 2, name: 'south' },
  ]);
});
