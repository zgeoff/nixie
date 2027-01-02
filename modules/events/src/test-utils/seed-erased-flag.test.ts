import { expect, test } from 'bun:test';
import { createTestStore } from '@heynixie/storage/test-utils';
import { openLocalKeyRing } from '../crypto/open-local-key-ring.ts';
import { EVENTS_OWNER } from '../log/events-owner.ts';
import { openEventLog } from '../open-event-log.ts';
import { buildOwnedProjections } from '../projections/build-owned-projections.ts';
import { NOTES_OWNER, buildNotesProjection } from './build-notes-projection.ts';
import { seedAttachments } from './seed-attachments.ts';
import { seedErasedFlag } from './seed-erased-flag.ts';

async function setupTest() {
  const keyRing = openLocalKeyRing(crypto.getRandomValues(new Uint8Array(32)));

  const store = await createTestStore([EVENTS_OWNER, NOTES_OWNER]);

  const log = openEventLog({
    keyRing,
    ids: { uuid: () => crypto.randomUUID() },
    projections: [buildOwnedProjections(NOTES_OWNER, [buildNotesProjection(1)])],
    inMemory: [],
  });

  await store.withWriteTransaction(async (tx) => {
    await log.bindKeyRing(tx);
    await log.syncProjections(tx);

    await log.append(tx, {
      eventID: 'e-1',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'notes.note', id: 'n-1' },
      payload: { text: 'x' },
    });
  });

  await seedAttachments(store, keyRing, 'e-1', [
    { attachmentID: 'a-1', sizeBytes: 1 },
    { attachmentID: 'a-2', sizeBytes: 1 },
  ]);

  return {
    store,
    log,
    readRows: () =>
      store.withReadTransaction(async (tx) => {
        const db = EVENTS_OWNER.toTables(tx);

        return {
          log: await db.selectFrom('events_log').selectAll().execute(),
          attachments: await db
            .selectFrom('events_attachments')
            .selectAll()
            .orderBy('attachment_id')
            .execute(),
          keyChecks: await db.selectFrom('events_key_check').selectAll().execute(),
          projections: await db.selectFrom('events_projections').selectAll().execute(),
          derived: await db.selectFrom('events_derived').selectAll().execute(),
        };
      }),
  };
}

test('it marks the event erased and leaves its attachment rows', async () => {
  const ctx = await setupTest();

  await seedErasedFlag(ctx.store, 'e-1');

  const rows = await ctx.readRows();

  expect({
    log: rows.log.map((row) => [row.erased, row.key_id, row.payload]),
    attachments: rows.attachments.length,
  }).toStrictEqual({ log: [[1, null, null]], attachments: 2 });
});
