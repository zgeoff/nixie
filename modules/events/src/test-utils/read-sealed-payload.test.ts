import { expect, test } from 'bun:test';
import { createTestStore } from '@heynixie/storage/test-utils';
import { openLocalKeyRing } from '../crypto/open-local-key-ring.ts';
import { EVENTS_OWNER } from '../log/events-owner.ts';
import { openEventLog } from '../open-event-log.ts';
import { buildOwnedProjections } from '../projections/build-owned-projections.ts';
import { NOTES_OWNER, buildNotesProjection } from './build-notes-projection.ts';
import { readSealedPayload } from './read-sealed-payload.ts';
import { seedErasedFlag } from './seed-erased-flag.ts';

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
  });

  return {
    store,
    writeNote: (eventID: string, noteID: string) =>
      store.withWriteTransaction(async (tx) => {
        await log.append(tx, {
          eventID,
          atMs: 1,
          actorID: 'actor-a',
          kind: 'notes.written',
          subject: { type: 'notes.note', id: noteID },
          payload: { text: 'Prune the quince.' },
        });
      }),
    readPayload: async (eventID: string) => {
      const row = await store.withReadTransaction((tx) =>
        EVENTS_OWNER.toTables(tx)
          .selectFrom('events_log')
          .select('payload')
          .where('event_id', '=', eventID)
          .executeTakeFirstOrThrow(),
      );

      return row.payload;
    },
  };
}

test('it reads the payload of the event on the subject as the store keeps it', async () => {
  const ctx = await setupTest();

  await ctx.writeNote('e-1', 'n-1');
  await ctx.writeNote('e-2', 'n-2');

  const sealed = await readSealedPayload(ctx.store, { kind: 'notes.written', subjectID: 'n-2' });
  const stored = await ctx.readPayload('e-2');

  expect<Uint8Array | null>(sealed).toStrictEqual(stored);
});

test('it throws when the payload of the event is erased', async () => {
  const ctx = await setupTest();

  await ctx.writeNote('e-1', 'n-1');

  await seedErasedFlag(ctx.store, 'e-1');

  await expect(
    readSealedPayload(ctx.store, { kind: 'notes.written', subjectID: 'n-1' }),
  ).rejects.toThrow('the notes.written event has no sealed payload');
});
