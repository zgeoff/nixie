import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { z } from 'zod';
import { readQueryRows } from '../read-query-rows';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { notebookChecklistsMigration } from './0128-notebook-checklists-migration';

test('it keeps page links and their reasons when adding item links, even on replay', async () => {
  const testDB = await createMigrationTestDB({ before: notebookChecklistsMigration });

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;
  const upgrade = () => db.transaction().execute((tx) => notebookChecklistsMigration.up(tx));

  await sql`insert into records(sequence,recorded_at,kind,snapshot_hash,payload) values
  (1,1000,'notebook.note_written','snapshot','{}'),(2,1001,'notebook.linked','snapshot','{}')`.execute(
    db,
  );

  await sql`insert into notebook_notes (note_id,short_id,state,version,text_seq,is_private,created_at,edited_at) values
    ('book','spine','active',1,1,0,1000,1000)`.execute(db);

  await sql`insert into notebook_links values('book:memory:page:cites','book','memory','page','cites',2,1001)`.execute(
    db,
  );

  await upgrade();

  await sql`insert into notebook_links values('book.1:memory:page:cites','book',1,'memory','page','cites',null,1002)`.execute(
    db,
  );

  await upgrade();

  const links = await readQueryRows(
    sql`select link_key,from_item,reason_seq from notebook_links order by from_item`,
    db,
    z.object({ link_key: z.string(), from_item: z.number(), reason_seq: z.number().nullable() }),
  );

  expect(nixieSchema.migrations.indexOf(notebookChecklistsMigration) + 1).toBe(128);

  expect(links).toStrictEqual([
    { link_key: 'book:memory:page:cites', from_item: 0, reason_seq: 2 },
    { link_key: 'book.1:memory:page:cites', from_item: 1, reason_seq: null },
  ]);
});
