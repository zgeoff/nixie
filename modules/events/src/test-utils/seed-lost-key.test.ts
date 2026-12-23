import { expect, test } from 'bun:test';
import { createTestStore } from '@heynixie/storage/test-utils';
import { openLocalKeyRing } from '../crypto/open-local-key-ring.ts';
import { EVENTS_OWNER } from '../log/events-owner.ts';
import { openEventLog } from '../open-event-log.ts';
import { buildOwnedProjections } from '../projections/build-owned-projections.ts';
import { NOTES_OWNER, buildNotesProjection } from './build-notes-projection.ts';
import { seedLostKey } from './seed-lost-key.ts';

async function setupTest() {
  const rootKey = crypto.getRandomValues(new Uint8Array(32));

  const store = await createTestStore([EVENTS_OWNER, NOTES_OWNER]);

  const log = openEventLog({
    keyRing: openLocalKeyRing(rootKey),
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

  return {
    store,
    log,
    countKeys: () =>
      store.withReadTransaction(async (tx) => {
        const keys = await EVENTS_OWNER.toTables(tx)
          .selectFrom('events_keys')
          .selectAll()
          .execute();

        return keys.length;
      }),
  };
}

test('it deletes the key of the event', async () => {
  const ctx = await setupTest();
  const before = await ctx.countKeys();

  await seedLostKey(ctx.store, 'e-1');

  const after = await ctx.countKeys();

  expect({ before, after }).toStrictEqual({ before: 1, after: 0 });
});
