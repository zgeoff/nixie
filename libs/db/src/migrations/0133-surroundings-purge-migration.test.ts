import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { z } from 'zod';
import { readQueryRows } from '../read-query-rows';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { surroundingsPurgeMigration } from './0133-surroundings-purge-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB({ before: surroundingsPurgeMigration });

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  const readRows = (query: ReturnType<typeof sql>) =>
    readQueryRows(query, db, z.record(z.string(), z.unknown()));

  return {
    runMigration: () => db.transaction().execute((tx) => surroundingsPurgeMigration.up(tx)),
    writeRecord: async (kind: string, payload: object): Promise<void> => {
      await sql`insert into records (recorded_at, kind, thread, snapshot_hash, payload)
        values (1, ${kind}, 'conversation', 'snapshot', ${JSON.stringify(payload)})`.execute(db);
    },
    writeTask: async (updatedSequence: number): Promise<void> => {
      await sql`insert into tasks
          (task_id, is_conversation, state, read_cursor, last_inbox_sequence, committed_steps,
            step_errors, claimable_at, created_sequence, updated_sequence)
        values ('conversation', 1, 'waiting', ${updatedSequence}, ${updatedSequence}, 0, 0, 0, 1,
          ${updatedSequence})`.execute(db);
    },
    removeRecords: () => sql`delete from records`.execute(db),
    readRecords: () =>
      readRows(sql`select sequence, kind, thread, payload from records order by sequence`),
    readThreads: () =>
      readRows(sql`select thread, first_sequence, last_sequence, record_count from threads`),
    readBrokenReferences: () => readRows(sql`pragma foreign_key_check`),
  };
}

test('it empties each company record in its place and keeps every other record', async () => {
  const ctx = await setupTest();

  await ctx.writeRecord('owner_message', { text: 'Is the kettle on?' });
  await ctx.writeRecord('conversation.surroundings', { hasCompany: true, version: 1 });
  await ctx.writeRecord('model.reply', { text: 'It is.' });
  await ctx.writeRecord('conversation.surroundings', { hasCompany: false, version: 2 });
  await ctx.runMigration();

  const records = await ctx.readRecords();

  expect(records).toStrictEqual([
    {
      sequence: 1,
      kind: 'owner_message',
      thread: 'conversation',
      payload: '{"text":"Is the kettle on?"}',
    },
    { sequence: 2, kind: 'record.purged', thread: null, payload: '{}' },
    { sequence: 3, kind: 'model.reply', thread: 'conversation', payload: '{"text":"It is."}' },
    { sequence: 4, kind: 'record.purged', thread: null, payload: '{}' },
  ]);
});

test('it leaves the company records out of the count of their thread', async () => {
  const ctx = await setupTest();

  await ctx.writeRecord('owner_message', { text: 'Is the kettle on?' });
  await ctx.writeRecord('conversation.surroundings', { hasCompany: true, version: 1 });
  await ctx.runMigration();

  const threads = await ctx.readThreads();

  expect(threads).toStrictEqual([
    { thread: 'conversation', first_sequence: 1, last_sequence: 1, record_count: 1 },
  ]);
});

test('it breaks no reference of a task whose last input was a company record', async () => {
  const ctx = await setupTest();

  await ctx.writeRecord('owner_message', { text: 'Is the kettle on?' });
  await ctx.writeRecord('conversation.surroundings', { hasCompany: true, version: 1 });
  await ctx.writeTask(2);
  await ctx.runMigration();

  const broken = await ctx.readBrokenReferences();

  expect(broken).toStrictEqual([]);
});

test('it still refuses to delete a record after the purge', async () => {
  const ctx = await setupTest();

  await ctx.writeRecord('conversation.surroundings', { hasCompany: true, version: 1 });
  await ctx.runMigration();

  await expect(ctx.removeRecords()).rejects.toThrow('records are append-only');
});
