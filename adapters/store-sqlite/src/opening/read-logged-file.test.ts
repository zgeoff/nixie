import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { registerTestCleanup } from '@zgeoff/testing';
import { createTempDir } from '@zgeoff/testing/fs';
import invariant from 'tiny-invariant';
import { removeRestoreStages } from '../backup/remove-restore-stages.ts';
import { openWriterLock } from '../open-writer-lock.ts';
import { readLoggedFile } from './read-logged-file.ts';

function setupTest() {
  const folder = createTempDir('log-inspection').path;
  const path = join(folder, 'garden.db');

  const db = new Database(path);

  registerTestCleanup(() => {
    db.close();
  });

  db.run('pragma journal_mode=wal');
  db.run('create table beds (name text)');

  return {
    path,
    takeLock: () => {
      const lock = openWriterLock(path);

      invariant(lock.kind === 'held', 'the first writer took its lock');
      registerTestCleanup(lock.release);
    },
    readFolders: () =>
      readdirSync(folder, { withFileTypes: true }).filter((entry) => entry.isDirectory()),
  };
}

test.each([
  { when: 'while inspecting', cleansUp: true },
  { when: 'after inspecting', cleansUp: false },
])('it reports a writer that took the first lock $when and discards the copy', async (row) => {
  const ctx = setupTest();

  const result = await readLoggedFile(ctx.path, undefined, (copy) => {
    ctx.takeLock();

    if (row.cleansUp) {
      removeRestoreStages(ctx.path, []);
    }

    using reader = new Database(copy, { readonly: true });

    return Promise.resolve(reader.query('select * from beds').all());
  });

  expect({ result, folders: ctx.readFolders() }).toStrictEqual({
    result: { kind: 'locked', path: ctx.path },
    folders: [],
  });
});
