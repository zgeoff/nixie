import { expect, test } from 'bun:test';
import { createTestStore } from '@heynixie/storage/test-utils';
import { openLocalKeyRing } from '../crypto/open-local-key-ring.ts';
import { EVENTS_OWNER } from '../log/events-owner.ts';
import { openEventLog } from '../open-event-log.ts';
import { buildOwnedProjections } from '../projections/build-owned-projections.ts';
import { NOTES_OWNER, buildNotesProjection } from './build-notes-projection.ts';
import { seedDamagedClear } from './seed-damaged-clear.ts';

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
  };
}

test('it leaves the envelope of the event unreadable', async () => {
  const ctx = await setupTest();

  await seedDamagedClear(ctx.store, 'e-1');

  const reading = ctx.store.withReadTransaction((tx) => ctx.log.readEnvelope(tx, 'e-1'));

  await expect(reading).rejects.toThrow('its clear fields could not be opened');
});
