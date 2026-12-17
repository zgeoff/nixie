import { expect, test } from 'bun:test';
import { createTestStore } from '@heynixie/storage/test-utils';
import { openLocalKeyRing } from '../crypto/open-local-key-ring.ts';
import { EVENTS_OWNER } from '../log/events-owner.ts';
import { openEventLog } from '../open-event-log.ts';
import { buildOwnedProjections } from '../projections/build-owned-projections.ts';
import { NOTES_OWNER, buildNotesProjection } from './build-notes-projection.ts';
import { seedDamagedDerived } from './seed-damaged-derived.ts';

async function setupTest() {
  const rootKey = crypto.getRandomValues(new Uint8Array(32));

  const store = await createTestStore([EVENTS_OWNER, NOTES_OWNER]);

  const log = openEventLog({
    keyRing: openLocalKeyRing(rootKey),
    ids: { uuid: () => crypto.randomUUID() },
    projections: [buildOwnedProjections(NOTES_OWNER, [buildNotesProjection('1')])],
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
      attachments: [
        { attachmentID: 'a-1', bytes: new Uint8Array([1]) },
        { attachmentID: 'a-2', bytes: new Uint8Array([2]) },
      ],
    });
  });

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

test('it changes the sealed bytes of the derived attachment', async () => {
  const ctx = await setupTest();

  await ctx.store.withWriteTransaction((tx) =>
    ctx.log.derived.put(tx, {
      eventID: 'e-1',
      name: 'vector',
      producer: 'encoder-a@1',
      bytes: new Uint8Array([1]),
    }),
  );

  const before = await ctx.readRows();

  await seedDamagedDerived(ctx.store, 'e-1', 'vector');

  const after = await ctx.readRows();

  expect(
    Buffer.from(after.derived[0]?.content ?? []).equals(
      Buffer.from(before.derived[0]?.content ?? []),
    ),
  ).toBe(false);
});
