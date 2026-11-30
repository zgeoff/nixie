import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readQueryRows } from '@heynixie/db/database';
import { sql } from 'kysely';
import { z } from 'zod';
import { getDataFilePath } from '../data/get-data-file-path';
import { startTestWriter } from './start-test-writer';

async function setupTest() {
  const directory = await mkdtemp(join(tmpdir(), 'test-writer-'));

  onTestFinished(() => rm(directory, { recursive: true, force: true }));

  return { directory };
}

test('it starts a writer on an empty folder with every migration already run', async () => {
  const ctx = await setupTest();
  const writer = await startTestWriter({ dataDir: ctx.directory });

  onTestFinished(() => writer.stop());

  expect(writer.migration.from).toBeGreaterThan(0);
  expect(writer.migration.from).toBe(writer.migration.to);
});

test('it starts a writer on a missing folder at the first epoch', async () => {
  const ctx = await setupTest();
  const writer = await startTestWriter({ dataDir: join(ctx.directory, 'data') });

  onTestFinished(() => writer.stop());

  expect(writer.epoch).toBe(1);
});

test('it keeps the data of a folder that already holds a database', async () => {
  const ctx = await setupTest();
  const first = await startTestWriter({ dataDir: ctx.directory });

  await sql`create table kept_rows (id integer primary key)`.execute(first.db);
  await first.stop();

  const writer = await startTestWriter({ dataDir: ctx.directory });

  onTestFinished(() => writer.stop());

  const rows = await readQueryRows(
    sql`select name from sqlite_master where name = 'kept_rows'`,
    writer.db,
    z.object({ name: z.string() }),
  );

  expect(rows).toStrictEqual([{ name: 'kept_rows' }]);
});

test('it migrates a folder that holds another file from the first migration', async () => {
  const ctx = await setupTest();

  await writeFile(join(ctx.directory, 'notes.txt'), 'a file the test wrote first');

  const writer = await startTestWriter({ dataDir: ctx.directory });

  onTestFinished(() => writer.stop());

  const hasDatabase = await Bun.file(getDataFilePath(ctx.directory, 'nixie.db')).exists();

  expect(writer.migration.from).toBe(0);
  expect(hasDatabase).toBeTrue();
});
