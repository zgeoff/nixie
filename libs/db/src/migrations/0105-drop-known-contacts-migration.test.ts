import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Kysely, sql } from 'kysely';
import { z } from 'zod';
import { runMigrations } from '../migration/run-migrations';
import { readQueryRows } from '../read-query-rows';
import { nixieSchema } from '../schema/nixie-schema';
import { SchemaTooNewError } from '../schema/schema-too-new-error';
import { buildSqliteWorkerDialect } from '../sqlite/build-sqlite-worker-dialect';
import { readRunPrefix } from '../test-utils/read-run-prefix';
import { dropKnownContactsMigration } from './0105-drop-known-contacts-migration';

async function setupTest() {
  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  const prefix = await readRunPrefix();
  const directory = await mkdtemp(join(tmpdir(), `${prefix}nixie-drop-known-contacts-`));

  stack.defer(() => rm(directory, { recursive: true, force: true }));

  const db = new Kysely<unknown>({
    dialect: buildSqliteWorkerDialect(join(directory, 'nixie.db')),
  });

  stack.defer(() => db.destroy());

  return {
    db,
    upgrade: () => runMigrations(db, { schema: nixieSchema, copyDir: directory }),
    startPreviousRelease: () =>
      runMigrations(db, {
        schema: { migrations: nixieSchema.migrations.slice(0, 104), oldestReader: 0 },
        copyDir: directory,
      }),
    writeContact: async (contactID: string, markedSequence: number) => {
      await sql`insert into known_contacts (contact_id, marked_sequence, unmarked_sequence)
        values (${contactID}, ${markedSequence}, null)`.execute(db);
    },
    writeContactPlace: async (contactID: string, markedSequence: number) => {
      await sql`insert into places (
          place_id, short_id, origin, kind, trust, added_by, added_sequence
        ) values (
          ${contactID}, ${contactID.slice(0, 8)}, 'contact', 'contact', 'known', 'you',
          ${markedSequence}
        )`.execute(db);
    },
    writeChange: async (sequence: number, projection: string) => {
      await sql`insert into records (sequence, recorded_at, kind, snapshot_hash, payload)
        values (${sequence}, 1767225600000, 'owner_message', 'snapshot-a', '{}')`.execute(db);

      await sql`insert into projection_changes (sequence, projection, row_key, row)
        values (${sequence}, ${projection}, 'key', null)`.execute(db);
    },
    readTables: () =>
      readQueryRows(
        sql`select name from sqlite_master where type = 'table' and name in ('known_contacts', 'places')
          order by name`,
        db,
        z.object({ name: z.string() }),
      ),
    readPlaces: () =>
      readQueryRows(
        sql`select place_id, origin, trust from places order by place_id`,
        db,
        z.object({ place_id: z.string(), origin: z.string(), trust: z.string() }),
      ),
    readChangedProjections: () =>
      readQueryRows(
        sql`select projection from projection_changes order by sequence`,
        db,
        z.object({ projection: z.string() }),
      ),
  };
}

test('it is the migration of version 105, which the release before cannot read', () => {
  expect(nixieSchema.migrations.indexOf(dropKnownContactsMigration) + 1).toBe(105);
  expect(nixieSchema.oldestReader).toBeGreaterThanOrEqual(105);
});

test('it refuses to open the upgraded database to the release before it', async () => {
  const ctx = await setupTest();

  await ctx.upgrade();

  const run = ctx.startPreviousRelease();

  await Promise.allSettled([run]);

  expect(run).rejects.toBeInstanceOf(SchemaTooNewError);
});

test('it drops the known contacts and keeps each contact as a place at known', async () => {
  const ctx = await setupTest();

  const contactID = crypto.randomUUID();

  await ctx.startPreviousRelease();
  await ctx.writeContact(contactID, 7);
  await ctx.writeContactPlace(contactID, 7);
  await ctx.upgrade();

  expect({ tables: await ctx.readTables(), places: await ctx.readPlaces() }).toStrictEqual({
    tables: [{ name: 'places' }],
    places: [{ place_id: contactID, origin: 'contact', trust: 'known' }],
  });
});

test('it removes the changes of the known contacts projection and keeps the others', async () => {
  const ctx = await setupTest();

  await ctx.startPreviousRelease();
  await ctx.writeChange(1, 'known_contacts');
  await ctx.writeChange(2, 'places');
  await ctx.upgrade();

  const changed = await ctx.readChangedProjections();

  expect(changed).toStrictEqual([{ projection: 'places' }]);
});

test('it stops and drops nothing when a known contact has no place', async () => {
  const ctx = await setupTest();

  await ctx.startPreviousRelease();
  await ctx.writeContact(crypto.randomUUID(), 7);

  const run = ctx.upgrade();

  await Promise.allSettled([run]);

  const tables = await ctx.readTables();

  expect(run).rejects.toThrow('has no place');
  expect(tables).toStrictEqual([{ name: 'known_contacts' }, { name: 'places' }]);
});
