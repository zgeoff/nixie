import { expect, test } from 'bun:test';
import { createTestStore } from '@heynixie/storage/test-utils';
import { openLocalKeyRing } from '../crypto/open-local-key-ring.ts';
import { openEventLog } from '../open-event-log.ts';
import { buildOwnedProjections } from '../projections/build-owned-projections.ts';
import { NOTES_OWNER, buildNotesProjection } from '../test-utils/build-notes-projection.ts';
import { seedLostKey, seedStaleProjections } from '../test-utils/index.ts';
import { EVENTS_OWNER } from './events-owner.ts';

async function setupTest() {
  const store = await createTestStore([EVENTS_OWNER, NOTES_OWNER]);

  const rootKey = crypto.getRandomValues(new Uint8Array(32));

  const log = openEventLog({
    keyRing: openLocalKeyRing(rootKey),
    ids: { uuid: () => crypto.randomUUID() },
    projections: [buildOwnedProjections(NOTES_OWNER, [buildNotesProjection(1)])],
    inMemory: [],
  });

  await store.withWriteTransaction(async (tx) => {
    await log.bindKeyRing(tx);
    await log.syncProjections(tx);

    for (const eventID of ['e-1', 'e-2']) {
      await log.append(tx, {
        eventID,
        atMs: 1,
        actorID: 'actor-a',
        kind: 'notes.written',
        subject: { type: 'notes.note', id: eventID },
        payload: { text: eventID },
      });
    }
  });

  return {
    store,
    log,
    readNotes: () =>
      store.withReadTransaction((tx) =>
        NOTES_OWNER.toTables(tx).selectFrom('notes_items').selectAll().orderBy('seq').execute(),
      ),
  };
}

test('it reports every subject type in a single recovery of lost keys', async () => {
  const ctx = await setupTest();

  await ctx.store.withWriteTransaction((tx) =>
    ctx.log.append(tx, {
      eventID: 'e-3',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'notes.folder', id: 'folder-1' },
      payload: { text: 'notes in the folder' },
    }),
  );

  await seedLostKey(ctx.store, 'e-1');
  await seedLostKey(ctx.store, 'e-3');

  await ctx.store.withWriteTransaction((tx) =>
    ctx.log.eraseKeyless(tx, { actorID: 'actor-a', atMs: 2 }),
  );

  const last = await ctx.store.withReadTransaction(async (tx) => ({
    note: await ctx.log.readLastForgetSeq(tx, ['notes.note']),
    folder: await ctx.log.readLastForgetSeq(tx, ['notes.folder']),
    label: await ctx.log.readLastForgetSeq(tx, ['notes.label']),
  }));

  expect(last).toStrictEqual({ note: 4, folder: 4, label: 0 });
});

test('it folds the same rows after a record key is gone, and counts as a forget', async () => {
  const ctx = await setupTest();

  await seedLostKey(ctx.store, 'e-1');

  const erased = await ctx.store.withWriteTransaction((tx) =>
    ctx.log.eraseKeyless(tx, { actorID: 'actor-a', atMs: 2 }),
  );

  const live = await ctx.readNotes();

  await seedStaleProjections(ctx.store);

  await ctx.store.withWriteTransaction((tx) => ctx.log.syncProjections(tx));

  const rebuilt = await ctx.readNotes();
  const lastForgetSeq = await ctx.store.withReadTransaction((tx) => ctx.log.readLastForgetSeq(tx));

  expect({ erased, texts: live.map((row) => row.text), rebuilt, lastForgetSeq }).toStrictEqual({
    erased: 1,
    texts: [null, 'e-2'],
    rebuilt: live,
    lastForgetSeq: 3,
  });
});
