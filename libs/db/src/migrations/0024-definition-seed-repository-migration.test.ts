import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { definitionSeedRepositoryMigration } from './0024-definition-seed-repository-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB({ before: definitionSeedRepositoryMigration });

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return { db };
}

test('it moves the schema to version 24, which the release before can still read', () => {
  expect(nixieSchema.migrations.indexOf(definitionSeedRepositoryMigration) + 1).toBe(24);
  expect(nixieSchema.oldestReader).toBeGreaterThanOrEqual(23);
});

test('it keeps each seed of a database it upgrades as it was, with no repository', async () => {
  const ctx = await setupTest();

  await sql`insert into records (sequence, recorded_at, kind, snapshot_hash, payload)
    values (1, 1767225600000, 'definitions_seeded', 'snapshot-a', '{}')`.execute(ctx.db);

  await sql`insert into personas (persona_version, instructions)
    values ('persona-a', '# Persona')`.execute(ctx.db);

  await sql`insert into definition_snapshots (snapshot_hash, persona_version, policy_hash, form,
    label, created_at)
    values ('snapshot-a', 'persona-a', 'policy-a', '{}', 'content-a', 1767225600000)`.execute(
    ctx.db,
  );

  await sql`insert into definition_seeds (seeded_at, source_id, source_kind, revision,
    content_hash, format_version, snapshot_hash, record_sequence)
    values (1767225600000, 'path:/srv/definitions', 'path', 'content-a', 'content-a', 1,
    'snapshot-a', 1)`.execute(ctx.db);

  await ctx.db.transaction().execute((tx) => definitionSeedRepositoryMigration.up(tx));

  const seeds = await sql`select seed, source_id, source_kind, source_repository, revision,
    content_hash from definition_seeds`.execute(ctx.db);

  expect(seeds.rows).toStrictEqual([
    {
      seed: 1,
      source_id: 'path:/srv/definitions',
      source_kind: 'path',
      source_repository: null,
      revision: 'content-a',
      content_hash: 'content-a',
    },
  ]);
});
