import { Database } from 'bun:sqlite';
import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync, statSync, truncateSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readLengthIssue } from './read-length-issue.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-length-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const path = join(folder, 'seeds.db');

  return {
    path,

    // A database that SQLite wrote with this page size and journal mode, then closed.
    writeDatabase: (pageSize: number, journal: string) => {
      const db = new Database(path);

      db.run(`pragma page_size = ${String(pageSize)}`);
      db.run(`pragma journal_mode = ${journal}`);
      db.run('create table seeds (name text)');
      db.run("insert into seeds values ('beans'), ('peas')");
      db.close();
    },
  };
}

test.each([
  { pageSize: 512, journal: 'delete' },
  { pageSize: 4096, journal: 'delete' },
  { pageSize: 4096, journal: 'wal' },
  { pageSize: 65_536, journal: 'wal' },
])('it finds nothing wrong with a database of $pageSize byte pages in $journal mode', (row) => {
  const ctx = setupTest();

  ctx.writeDatabase(row.pageSize, row.journal);

  expect(readLengthIssue(ctx.path)).toBeNull();
});

test('it finds one missing byte', () => {
  const ctx = setupTest();

  ctx.writeDatabase(4096, 'delete');

  const wholeBytes = statSync(ctx.path).size;

  truncateSync(ctx.path, wholeBytes - 1);

  expect(readLengthIssue(ctx.path)).toStrictEqual({
    kind: 'short',
    reason: `the file was cut short, to ${String(wholeBytes - 1)} of its ${String(wholeBytes)} bytes`,
  });
});

test('it throws for a file that is gone', () => {
  const ctx = setupTest();

  expect(() => readLengthIssue(ctx.path)).toThrow();
});
