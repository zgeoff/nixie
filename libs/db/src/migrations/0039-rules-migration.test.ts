import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { rulesMigration } from './0039-rules-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB({ before: rulesMigration });

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return { db };
}

test('it moves the schema to version 39', () => {
  expect(nixieSchema.migrations.indexOf(rulesMigration) + 1).toBe(39);
});

test('it keeps one runtime change in force per rule', async () => {
  const ctx = await setupTest();

  await ctx.db.transaction().execute((tx) => rulesMigration.up(tx));
  await sql`insert into rule_versions (rule_hash, rule) values ('hash-a', '{}')`.execute(ctx.db);

  await sql`insert into runtime_rules (change_id, rule_id, rule_hash, state, changed_by, reason,
    changed_at, updated_at) values ('change-a', 'allow-team-mail', 'hash-a', 'in_force', 'owner',
    'Team mail never needs a card.', 1, 1)`.execute(ctx.db);

  const second = sql`insert into runtime_rules (change_id, rule_id, rule_hash, state, changed_by,
    reason, changed_at, updated_at) values ('change-b', 'allow-team-mail', 'hash-a', 'in_force',
    'owner', 'Again.', 2, 2)`.execute(ctx.db);

  await second.catch(() => {});

  await expect(second).rejects.toMatchObject({ code: 'SQLITE_CONSTRAINT_UNIQUE' });
});
