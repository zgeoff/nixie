import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { z } from 'zod';
import { buildShortIDFromUUID } from '../build-short-id-from-uuid';
import { readQueryRows } from '../read-query-rows';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { placesMigration } from './0100-places-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB({ before: placesMigration });

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return {
    db,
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

test('it folds a known contact into a place at known, keeping its marked and unmarked sequences', async () => {
  const ctx = await setupTest();

  const contactID = crypto.randomUUID();

  await sql`insert into records (sequence, recorded_at, kind, snapshot_hash, payload)
    values (7, 1767225600000, 'owner_message', 'snapshot-a', '{}'),
      (9, 1767229200000, 'owner_message', 'snapshot-a', '{}')`.execute(ctx.db);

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

  await sql`insert into records (sequence, recorded_at, kind, snapshot_hash, payload)
    values (7, 1767225600000, 'owner_message', 'snapshot-a', '{}'),
      (9, 1767229200000, 'owner_message', 'snapshot-a', '{}')`.execute(ctx.db);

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
