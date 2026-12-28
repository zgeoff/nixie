import { expect, test } from 'bun:test';
import { createTestStore } from '@heynixie/storage/test-utils';
import { openLocalKeyRing } from '../crypto/open-local-key-ring.ts';
import { EVENTS_OWNER } from '../log/events-owner.ts';
import { openEventLog } from '../open-event-log.ts';
import { buildOwnedProjections } from '../projections/build-owned-projections.ts';
import { NOTES_OWNER, buildNotesProjection } from './build-notes-projection.ts';
import { seedGappedHistory } from './seed-gapped-history.ts';

async function setupTest() {
  const store = await createTestStore([EVENTS_OWNER, NOTES_OWNER]);

  const rootKey = crypto.getRandomValues(new Uint8Array(32));
  const ids = { uuid: () => crypto.getRandomValues(new Uint8Array(16)).toHex() };
  const writer = { keyRing: openLocalKeyRing(rootKey), ids };

  const log = openEventLog({
    ...writer,
    projections: [buildOwnedProjections(NOTES_OWNER, [buildNotesProjection(1)])],
    inMemory: [],
  });

  await store.withWriteTransaction((tx) => log.bindKeyRing(tx));

  return {
    seed: () => store.withWriteTransaction((tx) => seedGappedHistory(tx, writer)),
    readEvents: () => store.withReadTransaction((tx) => log.read(tx, {})),
    append: () =>
      store.withWriteTransaction((tx) =>
        log.append(tx, {
          eventID: 'new-1',
          atMs: 200,
          actorID: 'actor-a',
          kind: 'notes.written',
          subject: { type: 'notes.note', id: 'n-1' },
          payload: {},
        }),
      ),
  };
}

test('it appends the first native event after the highest imported sequence number despite gaps', async () => {
  const ctx = await setupTest();

  await ctx.seed();

  const before = await ctx.readEvents();

  expect(before.map((event) => [event.eventID, event.seq, event.origin])).toStrictEqual([
    ['old-1', 3, 'imported'],
    ['old-2', 7, 'imported'],
  ]);

  const appended = await ctx.append();
  const after = await ctx.readEvents();

  expect(appended).toMatchObject({ eventID: 'new-1', seq: 8, origin: 'native' });
  expect(after).toStrictEqual([...before, appended]);
});
