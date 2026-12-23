import { expect, test } from 'bun:test';
import { createTestStore } from '@heynixie/storage/test-utils';
import { openLocalKeyRing } from '../crypto/open-local-key-ring.ts';
import { openEventLog } from '../open-event-log.ts';
import { buildOwnedProjections } from '../projections/build-owned-projections.ts';
import { NOTES_OWNER, buildNotesProjection } from '../test-utils/build-notes-projection.ts';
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

  await store.withWriteTransaction((tx) => log.bindKeyRing(tx));

  return {
    log,
    store,
    probe: (noteID: string) =>
      store.withReadTransaction((tx) => log.probeHeld(tx, { type: 'notes.note', id: noteID })),
  };
}

test('it finds a subject by its own event or a quote of it, also once they are forgotten', async () => {
  const ctx = await setupTest();

  await ctx.store.withWriteTransaction(async (tx) => {
    await ctx.log.append(tx, {
      eventID: 'e-1',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'notes.note', id: 'n-1' },
      references: [
        { role: 'quotes', target: { type: 'notes.note', id: 'n-2' } },
        { role: 'cause', target: { type: 'notes.note', id: 'n-3' } },
      ],
      payload: { text: 'sow the peas' },
    });

    await ctx.log.erase(tx, { eventID: 'e-1' }, { actorID: 'actor-a', atMs: 2 });
  });

  const held = {
    own: await ctx.probe('n-1'),
    quoted: await ctx.probe('n-2'),
    cited: await ctx.probe('n-3'),
    unknown: await ctx.probe('n-4'),
  };

  expect(held).toStrictEqual({ own: true, quoted: true, cited: false, unknown: false });
});
