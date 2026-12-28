import { expect, test } from 'bun:test';
import { createTestStore } from '@heynixie/storage/test-utils';
import { sql } from 'kysely';
import type { Kysely } from 'kysely';
import type { EventsTables } from '../types.ts';
import { EVENTS_OWNER } from './events-owner.ts';

async function setupTest() {
  const store = await createTestStore([EVENTS_OWNER]);

  return {
    writeRaw: (write: (db: Kysely<EventsTables>) => Promise<unknown>) =>
      store.withWriteTransaction((tx) => write(EVENTS_OWNER.toTables(tx))),
  };
}

test.each([
  [
    'a payload stored as text',
    (db: Kysely<EventsTables>) =>
      sql`INSERT INTO events_log
      (event_id, at_ms, actor_id, kind, subject_type, subject_id, clear, origin, key_id, payload,
        erased, erased_at_ms, attachment_count)
      VALUES ('e-1', 1, 'actor-a', 'notes.written', 'notes.note', 'n-1', '{}', 'native', 'k-1',
        'not sealed bytes', 0, NULL, 0)`.execute(db),
  ],
  [
    'a wrapped key stored as text',
    (db: Kysely<EventsTables>) =>
      sql`INSERT INTO events_keys (key_id, wrapped) VALUES ('k-1', 'not sealed bytes')`.execute(db),
  ],
])('it refuses %s, so no read meets one', async (_name, writeText) => {
  const ctx = await setupTest();

  await expect(ctx.writeRaw(writeText)).rejects.toThrow(/cannot store TEXT value in BLOB column/u);
});

test('it gives each event erased before the reason was kept the reason its record shows', async () => {
  const store = await createTestStore([
    { name: EVENTS_OWNER.name, migrations: EVENTS_OWNER.migrations.slice(0, 1) },
  ]);

  await store.withWriteTransaction(async (tx) => {
    const db = EVENTS_OWNER.toTables(tx);

    for (const [eventID, actorID, erased] of [
      ['e-kept', 'actor-a', 0],
      ['e-forgotten', 'actor-a', 1],
      ['e-expired', 'actor-a', 1],
      ['e-imported', 'actor-a', 1],
      ['r-forget', 'actor-a', 0],
      ['r-expiry', 'system/kernel.result-expiry', 0],
    ] as const) {
      const kind = eventID.startsWith('r-') ? 'events.erased' : 'notes.written';
      const sealed = erased === 0 ? new Uint8Array([1]) : null;
      const keyID = erased === 0 ? `key-${eventID}` : null;

      if (keyID !== null) {
        await sql`INSERT INTO events_keys (key_id, wrapped)
          VALUES (${keyID}, ${sealed})`.execute(db);
      }

      await sql`INSERT INTO events_log
        (event_id, at_ms, actor_id, kind, subject_type, subject_id, clear, origin, key_id, payload,
          erased, erased_at_ms, attachment_count)
        VALUES (${eventID}, 1, ${actorID}, ${kind}, 'notes.note', ${eventID}, '{}', 'native',
          ${keyID}, ${sealed}, ${erased}, NULL, 0)`.execute(db);
    }

    for (const [recordID, eventID] of [
      ['r-forget', 'e-forgotten'],
      ['r-expiry', 'e-expired'],
    ] as const) {
      await db
        .insertInto('events_references')
        .values({
          event_id: recordID,
          position: 0,
          role: 'erases',
          target_type: 'events.event',
          target_id: eventID,
        })
        .execute();
    }
  });

  const migrated = await store.runMigrations([EVENTS_OWNER], 0);

  const read = await store.withReadTransaction(async (tx) => {
    const db = EVENTS_OWNER.toTables(tx);

    return {
      reasons: await db
        .selectFrom('events_log')
        .select(['event_id', 'erased_why'])
        .where('kind', '=', 'notes.written')
        .orderBy('seq')
        .execute(),
    };
  });

  expect({ migrated: migrated.kind, ...read }).toStrictEqual({
    migrated: 'migrated',
    reasons: [
      { event_id: 'e-kept', erased_why: null },
      { event_id: 'e-forgotten', erased_why: 'forget' },
      { event_id: 'e-expired', erased_why: 'expiry' },
      { event_id: 'e-imported', erased_why: null },
    ],
  });
});

test('it drops the mark of the last forget from the store of an earlier release, and keeps its events', async () => {
  const store = await createTestStore([
    { name: EVENTS_OWNER.name, migrations: EVENTS_OWNER.migrations.slice(0, 2) },
  ]);

  await store.withWriteTransaction(async (tx) => {
    const db = EVENTS_OWNER.toTables(tx);

    await sql`INSERT INTO events_log
      (event_id, at_ms, actor_id, kind, subject_type, subject_id, clear, origin, key_id, payload,
        erased, erased_at_ms, erased_why, attachment_count)
      VALUES ('e-1', 1, 'actor-a', 'notes.written', 'notes.note', 'n-1', '{}', 'native', NULL,
        NULL, 1, 2, 'forget', 0)`.execute(db);

    await sql`UPDATE events_last_forget SET seq = 1`.execute(db);
  });

  const migrated = await store.runMigrations([EVENTS_OWNER], 0);

  const read = await store.withReadTransaction(async (tx) => {
    const db = EVENTS_OWNER.toTables(tx);

    const marks = await sql`SELECT name FROM sqlite_schema
      WHERE name = 'events_last_forget'`.execute(db);

    return {
      marks: marks.rows,
      events: await db.selectFrom('events_log').select(['event_id', 'erased_why']).execute(),
    };
  });

  expect({ migrated: migrated.kind, ...read }).toStrictEqual({
    migrated: 'migrated',
    marks: [],
    events: [{ event_id: 'e-1', erased_why: 'forget' }],
  });
});
