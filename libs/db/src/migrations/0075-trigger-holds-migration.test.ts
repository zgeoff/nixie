import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { z } from 'zod';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { triggerHoldsMigration } from './0075-trigger-holds-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB();

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return { db };
}

test('it moves the schema to version 75', () => {
  expect(nixieSchema.migrations.indexOf(triggerHoldsMigration) + 1).toBe(75);
});

test('it adds a hold that is null for a definition armed without one', async () => {
  const ctx = await setupTest();

  await sql`insert into trigger_definitions
    (definition_id, source_id, definition_hash, target, trigger, after, updated_sequence)
    values ('reminder:a', 'schedule', 'h', 'conversation', '{}', 5, 1)`.execute(ctx.db);

  const rows = await sql`select hold_slot, hold_until from trigger_definitions`.execute(ctx.db);

  const holdsSchema = z.array(z.object({ hold_slot: z.null(), hold_until: z.null() }));
  const holds = holdsSchema.parse(rows.rows);

  expect(holds).toStrictEqual([{ hold_slot: null, hold_until: null }]);
});
