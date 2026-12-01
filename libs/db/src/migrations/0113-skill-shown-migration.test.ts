import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { z } from 'zod';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { skillShownMigration } from './0113-skill-shown-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB({ before: skillShownMigration });

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return {
    db,
    upgrade: () => db.transaction().execute((tx) => skillShownMigration.up(tx)),
    readColumns: async () => {
      const columns = await sql`select name from pragma_table_info('skill_shown')`.execute(db);

      const rows: unknown = columns.rows;

      return z
        .array(z.object({ name: z.string() }))
        .parse(rows)
        .map((column) => column.name);
    },
  };
}

test('it is the migration of version 113', () => {
  expect(nixieSchema.migrations.indexOf(skillShownMigration) + 1).toBe(113);
});

test('it creates the table of skills shown in a context', async () => {
  const ctx = await setupTest();

  await ctx.upgrade();

  const columns = await ctx.readColumns();

  expect(columns).toStrictEqual([
    'context_key',
    'skill_hash',
    'thread',
    'step_key',
    'generation',
    'result_sequence',
  ]);
});

test('it runs twice with no change', async () => {
  const ctx = await setupTest();

  await ctx.upgrade();
  await ctx.upgrade();

  const columns = await ctx.readColumns();

  expect(columns).toHaveLength(6);
});
