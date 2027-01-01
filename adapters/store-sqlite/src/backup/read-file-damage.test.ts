import { Database } from 'bun:sqlite';
import { expect, onTestFinished, test } from 'bun:test';
import { chmodSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { readFileDamage } from './read-file-damage.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-damage-'));

  onTestFinished(() => {
    chmodSync(folder, 0o700);
    rmSync(folder, { recursive: true, force: true });
  });

  const path = join(folder, 'keys.db');

  return {
    path,

    // A whole database that keeps its writes in a log beside it, as a store does.
    writeLoggedDatabase: () => {
      const db = new Database(path);

      db.run('pragma journal_mode = wal');
      db.run('create table keys (name text)');
      db.close();
    },
  };
}

test('it gives the reason for a file that is gone', async () => {
  const ctx = setupTest();

  const damage = await readFileDamage(ctx.path);

  expect(damage).toStrictEqual({ kind: 'unreadable', reason: expect.stringMatching(/^ENOENT: /u) });
});

test('it calls a file that this user may not read unreadable, and not damaged', async () => {
  const ctx = setupTest();

  writeFileSync(ctx.path, 'a pair of keys');
  chmodSync(ctx.path, 0o000);

  const damage = await readFileDamage(ctx.path);

  expect(damage).toStrictEqual({
    kind: 'unreadable',
    reason: expect.stringMatching(/^EACCES: permission denied/u),
  });
});

test('it checks a closed snapshot in a read-only folder without creating a log', async () => {
  const ctx = setupTest();

  ctx.writeLoggedDatabase();

  chmodSync(dirname(ctx.path), 0o500);

  const damage = await readFileDamage(ctx.path);

  expect({ damage, files: readdirSync(dirname(ctx.path)) }).toStrictEqual({
    damage: null,
    files: ['keys.db'],
  });
});

test('it calls a file damaged when it holds no database', async () => {
  const ctx = setupTest();

  writeFileSync(ctx.path, 'these bytes are not a database file, only plain text');

  const damage = await readFileDamage(ctx.path);

  expect(damage).toStrictEqual({ kind: 'damaged', reason: 'file is not a database' });
});

test('it says that a file is empty', async () => {
  const ctx = setupTest();

  writeFileSync(ctx.path, '');

  const damage = await readFileDamage(ctx.path);

  expect(damage).toStrictEqual({ kind: 'damaged', reason: 'the file is empty' });
});
