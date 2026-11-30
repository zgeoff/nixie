import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Kysely, sql } from 'kysely';
import { z } from 'zod';
import { buildShortIDFromUUID } from '../build-short-id-from-uuid';
import { runMigrations } from '../migration/run-migrations';
import { readQueryRows } from '../read-query-rows';
import { nixieSchema } from '../schema/nixie-schema';
import { SchemaTooNewError } from '../schema/schema-too-new-error';
import { buildSqliteWorkerDialect } from '../sqlite/build-sqlite-worker-dialect';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { readRunPrefix } from '../test-utils/read-run-prefix';
import { placesMigration } from './0100-places-migration';

async function setupTest() {
  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  const prefix = await readRunPrefix();
  const directory = await mkdtemp(join(tmpdir(), `${prefix}nixie-places-migration-`));

  stack.defer(() => rm(directory, { recursive: true, force: true }));

  const db = new Kysely<unknown>({
    dialect: buildSqliteWorkerDialect(join(directory, 'nixie.db')),
  });

  stack.defer(() => db.destroy());

  return {
    db,
    openBeforePlaces: async () => {
      const testDB = await createMigrationTestDB({ before: placesMigration });

      return stack.use(testDB);
    },
    readPlaces: () =>
      readQueryRows(
        sql`select place_id, short_id, origin, kind, trust, added_by, added_sequence,
          removed_sequence from places order by added_sequence`,
        db,
        z.object({
          place_id: z.string(),
          short_id: z.string(),
          origin: z.string(),
          kind: z.string(),
          trust: z.string(),
          added_by: z.string(),
          added_sequence: z.number(),
          removed_sequence: z.number().nullable(),
        }),
      ),
  };
}

test('it registers as migration 100, which the release before cannot read', () => {
  expect(nixieSchema.migrations.indexOf(placesMigration) + 1).toBe(100);
  expect(nixieSchema.oldestReader).toBeGreaterThanOrEqual(100);
});

test('it refuses to open the upgraded database to the release before it', async () => {
  const ctx = await setupTest();
  const testDB = await ctx.openBeforePlaces();

  await runMigrations(testDB.db, { schema: nixieSchema, copyDir: testDB.directory });

  const run = runMigrations(testDB.db, {
    schema: { migrations: nixieSchema.migrations.slice(0, 99), oldestReader: 0 },
    copyDir: testDB.directory,
  });

  await Promise.allSettled([run]);

  expect(run).rejects.toBeInstanceOf(SchemaTooNewError);
});

test('it folds a known contact into a place at known, keeping its marked and unmarked sequences', async () => {
  const ctx = await setupTest();

  const contactID = crypto.randomUUID();

  await sql`create table known_contacts (
    contact_id text primary key,
    marked_sequence integer not null,
    unmarked_sequence integer
  ) strict`.execute(ctx.db);

  await sql`create table projection_changes (
    sequence integer not null,
    projection text not null,
    row_key text not null,
    row text
  )`.execute(ctx.db);

  await sql`insert into known_contacts values (${contactID}, 7, 9)`.execute(ctx.db);
  await ctx.db.transaction().execute((tx) => placesMigration.up(tx));

  const rows = await ctx.readPlaces();

  expect(rows).toStrictEqual([
    {
      place_id: contactID,
      short_id: buildShortIDFromUUID(contactID),
      origin: 'contact',
      kind: 'contact',
      trust: 'known',
      added_by: 'you',
      added_sequence: 7,
      removed_sequence: 9,
    },
  ]);
});

test('it writes the change of each contact record that the places fold would write', async () => {
  const ctx = await setupTest();

  const contactID = crypto.randomUUID();

  await sql`create table known_contacts (
    contact_id text primary key,
    marked_sequence integer not null,
    unmarked_sequence integer
  ) strict`.execute(ctx.db);

  await sql`create table projection_changes (
    sequence integer not null,
    projection text not null,
    row_key text not null,
    row text
  )`.execute(ctx.db);

  await sql`insert into known_contacts values (${contactID}, 7, 9)`.execute(ctx.db);
  await ctx.db.transaction().execute((tx) => placesMigration.up(tx));

  const changes = await readQueryRows(
    sql`select sequence, row_key, row from projection_changes where projection = 'places'
      order by sequence`,
    ctx.db,
    z.object({ sequence: z.number(), row_key: z.string(), row: z.string() }),
  );

  const placeRow = {
    place_id: contactID,
    short_id: buildShortIDFromUUID(contactID),
    origin: 'contact',
    kind: 'contact',
    trust: 'known',
    added_by: 'you',
    name: null,
    domain: null,
    subdomains: null,
    added_sequence: 7,
    removed_sequence: null,
    name_sequence: null,
    last_used_at: null,
  };

  expect(changes).toStrictEqual([
    { sequence: 7, row_key: contactID, row: JSON.stringify(placeRow) },
    {
      sequence: 9,
      row_key: contactID,
      row: JSON.stringify({ ...placeRow, removed_sequence: 9 }),
    },
  ]);
});
