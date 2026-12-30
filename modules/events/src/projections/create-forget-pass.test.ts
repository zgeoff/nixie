import { expect, test } from 'bun:test';
import { createTestStore } from '@heynixie/storage/test-utils';
import { sql } from 'kysely';
import { openLocalKeyRing } from '../crypto/open-local-key-ring.ts';
import { EVENTS_OWNER } from '../log/events-owner.ts';
import { openEventLog } from '../open-event-log.ts';
import { NOTES_OWNER, buildNotesProjection } from '../test-utils/build-notes-projection.ts';
import type { NotesTables } from '../test-utils/build-notes-projection.ts';
import { seedDamagedClear, seedDamagedPayload } from '../test-utils/index.ts';
import type { MarkedProjection, Projection } from '../types.ts';
import { buildOwnedProjections } from './build-owned-projections.ts';

async function setupTest() {
  const store = await createTestStore([EVENTS_OWNER, NOTES_OWNER]);

  const keyRing = openLocalKeyRing(crypto.getRandomValues(new Uint8Array(32)));
  const notes = buildNotesProjection(1);
  const marked: MarkedProjection[] = [];

  const openLog = (projection: Projection<NotesTables>, options: { mustForget?: true } = {}) =>
    openEventLog({
      keyRing,
      ids: { uuid: () => crypto.randomUUID() },
      projections: [buildOwnedProjections(NOTES_OWNER, [projection], options)],
      inMemory: [],
      onProjectionMarked: (mark) => {
        marked.push(mark);
      },
    });

  const log = openLog(notes);

  await store.withWriteTransaction(async (tx) => {
    await log.bindKeyRing(tx);
    await log.syncProjections(tx);

    for (const eventID of ['e-1', 'e-2', 'e-3']) {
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
    by: { actorID: 'actor-a', atMs: 2 },
    notes,
    marked,
    openLog,
    log,
    readLabels: async () => {
      const rows = await store.withReadTransaction((tx) =>
        NOTES_OWNER.toTables(tx).selectFrom('notes_items').select('label').orderBy('seq').execute(),
      );

      return rows.map((row) => row.label);
    },
    readTexts: async () => {
      const rows = await store.withReadTransaction((tx) =>
        NOTES_OWNER.toTables(tx).selectFrom('notes_items').selectAll().orderBy('seq').execute(),
      );

      return rows.map((row) => row.text);
    },
  };
}

test('it erases past a projection whose forget throws, and marks it with its other rows rebuilt', async () => {
  const ctx = await setupTest();

  const log = ctx.openLog({
    ...ctx.notes,
    forget: () => Promise.reject(new Error('no row for the note')),
  });

  const erased = await ctx.store.withWriteTransaction((tx) =>
    log.erase(tx, { eventID: 'e-1' }, ctx.by),
  );

  expect({
    erased: erased.erasedEventIDs,
    texts: await ctx.readTexts(),
    marked: ctx.marked,
  }).toStrictEqual({
    erased: ['e-1'],
    texts: ['e-2', 'e-3'],
    marked: [{ name: 'notes.items', reason: 'no row for the note' }],
  });
});

test('it reads an owner as whole again once a start rebuilt the projection that skipped an event', async () => {
  const ctx = await setupTest();

  const log = ctx.openLog({
    ...ctx.notes,
    forget: () => Promise.reject(new Error('no row for the note')),
  });

  const before = await ctx.store.withReadTransaction((tx) =>
    log.readIsWhole(tx, 'notes', ['items']),
  );

  const during = await ctx.store.withWriteTransaction(async (tx) => {
    await log.erase(tx, { eventID: 'e-1' }, ctx.by);

    return log.readIsWhole(tx, 'notes', ['items']);
  });

  const after = await ctx.store.withWriteTransaction(async (tx) => {
    await ctx.log.syncProjections(tx);

    return ctx.log.readIsWhole(tx, 'notes', ['items']);
  });

  expect({ before, during, after }).toStrictEqual({ before: true, during: false, after: true });
});

test('it erases past a projection that breaks a constraint of its own table', async () => {
  const ctx = await setupTest();

  const log = ctx.openLog({
    ...ctx.notes,

    // Inserts the row again, which the live table already holds.
    forget: (db, event) => ctx.notes.apply(db, { ...event, data: {} }),
  });

  await ctx.store.withWriteTransaction((tx) => log.erase(tx, { eventID: 'e-1' }, ctx.by));

  // The rebuild starts from no rows, so the insert works there and nothing is left to mark.
  expect({ texts: await ctx.readTexts(), marked: ctx.marked }).toStrictEqual({
    texts: [null, 'e-2', 'e-3'],
    marked: [],
  });
});

test('it leaves a damaged record beside the forgotten one out of the rebuild', async () => {
  const ctx = await setupTest();

  const log = ctx.openLog({
    ...ctx.notes,
    forget: () => Promise.reject(new Error('no row for the note')),
  });

  await seedDamagedPayload(ctx.store, 'e-2');

  await ctx.store.withWriteTransaction((tx) => log.erase(tx, { eventID: 'e-1' }, ctx.by));

  const synced = await ctx.store.withWriteTransaction((tx) => log.syncProjections(tx));

  expect({ synced: synced.kind, texts: await ctx.readTexts() }).toStrictEqual({
    synced: 'synced',
    texts: ['e-3'],
  });
});

test('it marks a projection that needs the clear fields a forgotten event lost', async () => {
  const ctx = await setupTest();

  const log = ctx.openLog({
    ...ctx.notes,
    forget: (_db, event) =>
      event.isClearLost === true ? Promise.reject(new Error('no label')) : Promise.resolve(),
  });

  await seedDamagedClear(ctx.store, 'e-1');

  await ctx.store.withWriteTransaction((tx) => log.erase(tx, { eventID: 'e-1' }, ctx.by));

  expect({ texts: await ctx.readTexts(), marked: ctx.marked }).toStrictEqual({
    texts: ['e-2', 'e-3'],
    marked: [{ name: 'notes.items', reason: 'no label' }],
  });
});

test('it rebuilds a marked projection whole at the next sync once its forget works', async () => {
  const ctx = await setupTest();

  const broken = ctx.openLog({
    ...ctx.notes,
    forget: () => Promise.reject(new Error('no row for the note')),
  });

  await ctx.store.withWriteTransaction((tx) => broken.erase(tx, { eventID: 'e-1' }, ctx.by));

  ctx.marked.length = 0;

  const resets: string[] = [];

  const fixed = ctx.openLog({
    ...ctx.notes,
    reset: async (db) => {
      resets.push(ctx.notes.name);

      await ctx.notes.reset(db);
    },
  });

  await ctx.store.withWriteTransaction((tx) => fixed.syncProjections(tx));
  await ctx.store.withWriteTransaction((tx) => fixed.syncProjections(tx));

  expect({ texts: await ctx.readTexts(), marked: ctx.marked, resets }).toStrictEqual({
    texts: [null, 'e-2', 'e-3'],
    marked: [],
    resets: ['items'],
  });
});

test('it keeps a row by the reason its words went, the same live and rebuilt, through a drop and a forget', async () => {
  const ctx = await setupTest();

  const buildListed = (version: number): Projection<NotesTables> => ({
    ...ctx.notes,
    version,
    forget: (db, event) => {
      const why = event.payload.kind === 'erased' ? event.payload.why : null;

      return ctx.notes.forget(db, { ...event, clear: { label: why } });
    },
  });

  const log = ctx.openLog(buildListed(1));

  const rebuildLabels = async (version: number) => {
    const live = await ctx.readLabels();

    const next = ctx.openLog(buildListed(version));

    await ctx.store.withWriteTransaction((tx) => next.syncProjections(tx));

    return { live, rebuilt: await ctx.readLabels() };
  };

  const page = { type: 'notes.note', id: 'e-1' };

  await ctx.store.withWriteTransaction((tx) => log.dropWords(tx, page, ctx.by));

  const dropped = await rebuildLabels(2);

  await ctx.store.withWriteTransaction((tx) => log.erase(tx, { subject: page }, ctx.by));

  const forgotten = await rebuildLabels(3);

  expect({ dropped, forgotten }).toStrictEqual({
    dropped: { live: ['dropped', null, null], rebuilt: ['dropped', null, null] },
    forgotten: { live: ['forget', null, null], rebuilt: ['forget', null, null] },
  });
});

test('it fails the erase when a projection that must forget throws', async () => {
  const ctx = await setupTest();

  const log = ctx.openLog(
    { ...ctx.notes, forget: () => Promise.reject(new Error('no row for the note')) },
    { mustForget: true },
  );

  const erasing = ctx.store.withWriteTransaction((tx) => log.erase(tx, { eventID: 'e-1' }, ctx.by));

  await expect(erasing).rejects.toThrow('no row for the note');

  const texts = await ctx.readTexts();

  expect(texts).toStrictEqual(['e-1', 'e-2', 'e-3']);
});

test('it fails an expiry whose projection throws, so the expiry can leave the record', async () => {
  const ctx = await setupTest();

  const log = ctx.openLog({
    ...ctx.notes,
    forget: () => Promise.reject(new Error('no row for the note')),
  });

  const expiring = ctx.store.withWriteTransaction((tx) =>
    log.erase(tx, { eventID: 'e-1' }, { ...ctx.by, why: 'expiry' }),
  );

  await expect(expiring).rejects.toThrow('no row for the note');

  expect(ctx.marked).toStrictEqual([]);
});

test('it leaves a quote whose projection breaks a constraint of its own table, and erases the other', async () => {
  const ctx = await setupTest();

  const log = ctx.openLog({
    ...ctx.notes,

    // Inserts the row of one note again, which the live table already holds.
    forget: (db, event) =>
      event.eventID === 'q-1'
        ? ctx.notes.apply(db, { ...event, data: {} })
        : ctx.notes.forget(db, event),
  });

  const erased = await ctx.store.withWriteTransaction(async (tx) => {
    for (const eventID of ['q-1', 'q-2']) {
      await log.append(tx, {
        eventID,
        atMs: 1,
        actorID: 'actor-a',
        kind: 'notes.written',
        subject: { type: 'notes.note', id: eventID },
        references: [{ role: 'quotes', target: { type: 'notes.note', id: 'e-1' } }],
        payload: { text: eventID },
      });
    }

    return log.eraseQuotes(tx, { type: 'notes.note', id: 'e-1' }, { ...ctx.by, why: 'expiry' });
  });

  expect(erased).toStrictEqual({
    erasedEventIDs: ['q-2'],
    erasedSubjectTypes: ['notes.note'],
    leftEventIDs: ['q-1'],
  });
});

test('it fails the erase when the store refuses a write', async () => {
  const ctx = await setupTest();

  await ctx.store.withWriteTransaction(async (tx) => {
    await sql`
      create trigger jam_notes before update on notes_items
      begin select raise(abort, 'the disk is full'); end
    `.execute(NOTES_OWNER.toTables(tx));
  });

  const erasing = ctx.store.withWriteTransaction((tx) =>
    ctx.log.erase(tx, { eventID: 'e-1' }, ctx.by),
  );

  await expect(erasing).rejects.toThrow('the disk is full');
});
