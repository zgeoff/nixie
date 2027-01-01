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

test.each([
  ['an unknown origin', 'other', 1, null],
  ['an unknown erasure reason', 'imported', 1, 'other'],
  ['an erasure reason on a present event', 'native', 0, 'forget'],
] as const)('it refuses %s', async (_name, origin, erased, why) => {
  const ctx = await setupTest();

  const sealed = erased === 0 ? new Uint8Array([1]) : null;
  const keyID = erased === 0 ? 'k-1' : null;

  const write = ctx.writeRaw((db) =>
    sql`INSERT INTO events_log
      (event_id, at_ms, actor_id, kind, subject_type, subject_id, clear, origin, key_id, payload,
        erased, erased_why, attachment_count)
      VALUES ('e-1', 1, 'actor-a', 'notes.written', 'notes.note', 'n-1', '{}', ${origin}, ${keyID},
        ${sealed}, ${erased}, ${why}, 0)`.execute(db),
  );

  await expect(write).rejects.toThrow(/CHECK constraint failed/u);
});
