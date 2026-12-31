import { expect, test } from 'bun:test';
import { createTestStore } from '@heynixie/storage/test-utils';
import { openLocalKeyRing } from '../crypto/open-local-key-ring.ts';
import { EVENTS_OWNER } from '../log/events-owner.ts';
import { openEventLog } from '../open-event-log.ts';
import { buildOwnedProjections } from '../projections/build-owned-projections.ts';
import { KEYED_OWNER, buildKeyedProjection } from '../test-utils/build-keyed-projection.ts';
import { NOTES_OWNER, buildNotesProjection } from '../test-utils/build-notes-projection.ts';
import type { EventMigration, OwnedProjections } from '../types.ts';

async function setupTest() {
  let drawn = 0;

  const drawID = () => {
    drawn += 1;

    return `id-${String(drawn)}`;
  };

  const store = await createTestStore([EVENTS_OWNER, NOTES_OWNER, KEYED_OWNER]);

  const notes = buildOwnedProjections(NOTES_OWNER, [buildNotesProjection(1)]);

  // Another owner's projection of the notes.
  const keyed = buildOwnedProjections(KEYED_OWNER, [
    { ...buildKeyedProjection(1), kinds: ['notes.written'] },
  ]);

  const nest: EventMigration = {
    name: 'nest-value',
    kinds: ['notes.written'],
    up: (event) => ({ ...event, payload: event.payload && { value: event.payload } }),
  };

  // Does what a start does with the log, and returns what each step gave.
  const start = (
    projections: readonly OwnedProjections[],
    migrations: readonly EventMigration[],
  ) => {
    const log = openEventLog({
      keyRing: openLocalKeyRing(new Uint8Array(32).fill(1)),
      ids: { uuid: drawID },
      projections,
      inMemory: [],
      migrations: [{ owner: 'notes', migrations }],
    });

    return store.withWriteTransaction(async (tx) => {
      await log.bindKeyRing(tx);

      const ran = await log.runEventMigrations(tx);
      const synced = await log.syncProjections(tx);

      return { log, ran, synced };
    });
  };

  const first = await start([notes, keyed], []);

  await store.withWriteTransaction((tx) =>
    first.log.append(tx, {
      eventID: 'fig',
      atMs: 1,
      actorID: 'owner',
      kind: 'notes.written',
      subject: { type: 'notes.note', id: 'fig' },
      payload: { value: 'old' },
    }),
  );

  return {
    notes,
    keyed,
    nest,
    start,
    readKeyed: () =>
      store.withReadTransaction((tx) =>
        KEYED_OWNER.toTables(tx).selectFrom('keyed_items').select('value').execute(),
      ),
  };
}

test('it has the next sync rebuild a projection of another owner that lists a migrated kind', async () => {
  const ctx = await setupTest();
  const started = await ctx.start([ctx.notes, ctx.keyed], [ctx.nest]);
  const keyed = await ctx.readKeyed();

  expect([started.ran, started.synced, keyed]).toStrictEqual([
    { kind: 'migrated', applied: ['notes.nest-value'] },
    { kind: 'synced' },
    [{ value: '{"value":"old"}' }],
  ]);
});

test('it has a projection that was not installed rebuilt when it returns', async () => {
  const ctx = await setupTest();

  await ctx.start([ctx.notes], [ctx.nest]);

  const before = await ctx.readKeyed();

  await ctx.start([ctx.notes, ctx.keyed], [ctx.nest]);

  const after = await ctx.readKeyed();

  expect([before, after]).toStrictEqual([[{ value: 'old' }], [{ value: '{"value":"old"}' }]]);
});
