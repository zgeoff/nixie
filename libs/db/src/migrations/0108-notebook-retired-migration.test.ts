import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { notebookRetiredMigration } from './0108-notebook-retired-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB({ before: notebookRetiredMigration });

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return {
    db,
    upgrade: () => db.transaction().execute((tx) => notebookRetiredMigration.up(tx)),
    writeNote: async (noteID: string) => {
      await sql`insert into records (sequence, recorded_at, kind, snapshot_hash, payload)
        values (1, 1767225600000, 'notebook.note_written', 'snapshot-a', '{}')`.execute(db);

      await sql`insert into notebook_notes (note_id, short_id, state, version, text_seq,
          is_private, created_at, edited_at)
        values (${noteID}, 'n4w8k2c6rd', 'active', 1, 1, 0, 1767225600000, 1767225600000)`.execute(
        db,
      );
    },
  };
}

test('it is the migration of version 108', () => {
  expect(nixieSchema.migrations.indexOf(notebookRetiredMigration) + 1).toBe(108);
});

test('it adds a null retired_at to every note of the release before', async () => {
  const ctx = await setupTest();

  await ctx.writeNote('note-a');
  await ctx.upgrade();

  const rows = await sql`select note_id, retired_at from notebook_notes`.execute(ctx.db);

  expect(rows.rows).toStrictEqual([{ note_id: 'note-a', retired_at: null }]);
});

test('it runs twice with no change', async () => {
  const ctx = await setupTest();

  await ctx.writeNote('note-a');
  await ctx.upgrade();
  await ctx.upgrade();

  const rows = await sql`select note_id, retired_at from notebook_notes`.execute(ctx.db);

  expect(rows.rows).toStrictEqual([{ note_id: 'note-a', retired_at: null }]);
});
