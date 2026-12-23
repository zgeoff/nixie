import { expect, test } from 'bun:test';
import { createTestStore } from '@heynixie/storage/test-utils';
import { openLocalKeyRing } from '../crypto/open-local-key-ring.ts';
import { openEventLog } from '../open-event-log.ts';
import { buildOwnedProjections } from '../projections/build-owned-projections.ts';
import { NOTES_OWNER, buildNotesProjection } from '../test-utils/build-notes-projection.ts';
import { seedDamagedClear } from '../test-utils/index.ts';
import type { Reference } from '../types.ts';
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

  const by = { actorID: 'actor-a', atMs: 2 };

  return {
    store,
    writeNote: (eventID: string, noteID: string, references: readonly Reference[] = []) =>
      store.withWriteTransaction((tx) =>
        log.append(tx, {
          eventID,
          atMs: 1,
          actorID: 'actor-a',
          kind: 'notes.written',
          subject: { type: 'notes.note', id: noteID },
          references,
          payload: { text: eventID },
        }),
      ),
    expire: (eventID: string) =>
      store.withWriteTransaction((tx) => log.erase(tx, { eventID }, { ...by, why: 'expiry' })),
    drop: (noteID: string) =>
      store.withWriteTransaction((tx) => log.dropWords(tx, { type: 'notes.note', id: noteID }, by)),
    trace: async (noteID: string) => {
      const traced = await store.withReadTransaction((tx) =>
        log.traceCopies(tx, [{ type: 'notes.note', id: noteID }]),
      );

      return {
        events: traced.events.map((event) => event.eventID),
        subjects: traced.subjects.map((subject) => subject.id),
      };
    },
  };
}

test('it reaches a copy, a quote and a copy of the copy', async () => {
  const ctx = await setupTest();

  await ctx.writeNote('source', 'n-1');

  await ctx.writeNote('copy', 'n-2', [
    { role: 'copies', target: { type: 'notes.note', id: 'n-1' } },
  ]);

  await ctx.writeNote('quote', 'n-3', [
    { role: 'quotes', target: { type: 'notes.note', id: 'n-1' } },
  ]);

  await ctx.writeNote('copy-of-copy', 'n-4', [
    { role: 'copies', target: { type: 'notes.note', id: 'n-2' } },
  ]);

  await ctx.writeNote('unrelated', 'n-5', [
    { role: 'cause', target: { type: 'notes.note', id: 'n-1' } },
  ]);

  const traced = await ctx.trace('n-1');

  expect(traced).toStrictEqual({
    events: ['source', 'copy', 'quote', 'copy-of-copy'],
    subjects: ['n-1', 'n-2', 'n-3', 'n-4'],
  });
});

test('it reaches the event a copy came from', async () => {
  const ctx = await setupTest();

  await ctx.writeNote('source', 'n-1');

  await ctx.writeNote('copy', 'n-2', [
    { role: 'copied-from', target: { type: 'event', id: 'source' } },
  ]);

  const traced = await ctx.trace('n-2');

  expect(traced).toStrictEqual({
    events: ['source', 'copy'],
    subjects: ['n-2', 'n-1'],
  });
});

test('it reaches the imported copies of an event, and none that only share where they came from', async () => {
  const ctx = await setupTest();

  const copiedFrom = [{ role: 'copied-from', target: { type: 'event', id: 'source' } }];

  await ctx.writeNote('source', 'n-1');
  await ctx.writeNote('copy', 'n-2', copiedFrom);
  await ctx.writeNote('other-copy', 'n-3', copiedFrom);

  const traced = { source: await ctx.trace('n-1'), copy: await ctx.trace('n-2') };

  expect(traced).toStrictEqual({
    source: { events: ['source', 'copy', 'other-copy'], subjects: ['n-1', 'n-2', 'n-3'] },
    copy: { events: ['source', 'copy'], subjects: ['n-2', 'n-1'] },
  });
});

test('it reaches the imported copies of an event that is both where a copy came from and a copy', async () => {
  const ctx = await setupTest();

  const fromOrigin = { role: 'copied-from', target: { type: 'event', id: 'origin' } };

  await ctx.writeNote('quote', 'n-2', [
    { role: 'quotes', target: { type: 'notes.note', id: 'n-1' } },
  ]);

  await ctx.writeNote('origin', 'n-3', [
    { role: 'copied-from', target: { type: 'event', id: 'quote' } },
  ]);

  await ctx.writeNote('source', 'n-1', [fromOrigin]);
  await ctx.writeNote('downstream', 'n-4', [fromOrigin]);

  const traced = await ctx.trace('n-1');

  expect(traced.events).toStrictEqual(['quote', 'origin', 'source', 'downstream']);
});

test('it stops at a subject that keeps an event it does not reach', async () => {
  const ctx = await setupTest();

  await ctx.writeNote('source', 'n-1');

  await ctx.writeNote('copy', 'n-2', [
    { role: 'copies', target: { type: 'notes.note', id: 'n-1' } },
  ]);

  await ctx.writeNote('own-words', 'n-2');

  await ctx.writeNote('copy-of-kept', 'n-3', [
    { role: 'copies', target: { type: 'notes.note', id: 'n-2' } },
  ]);

  const traced = await ctx.trace('n-1');

  expect(traced).toStrictEqual({ events: ['source', 'copy'], subjects: ['n-1'] });
});

test.each([
  ['expired', 'expire', 'copy'],
  ['dropped', 'drop', 'n-2'],
] as const)('it passes through a link whose words %s', async (_name, remove, target) => {
  const ctx = await setupTest();

  await ctx.writeNote('source', 'n-1');

  await ctx.writeNote('copy', 'n-2', [
    { role: 'copies', target: { type: 'notes.note', id: 'n-1' } },
  ]);

  await ctx.writeNote('copy-of-copy', 'n-3', [
    { role: 'copies', target: { type: 'notes.note', id: 'n-2' } },
  ]);

  await ctx[remove](target);

  const traced = await ctx.trace('n-1');

  expect(traced).toStrictEqual({
    events: ['source', 'copy', 'copy-of-copy'],
    subjects: ['n-1', 'n-2', 'n-3'],
  });
});

test('it reaches a damaged record and what copies it', async () => {
  const ctx = await setupTest();

  await ctx.writeNote('source', 'n-1');

  await ctx.writeNote('copy', 'n-2', [
    { role: 'copies', target: { type: 'notes.note', id: 'n-1' } },
  ]);

  await ctx.writeNote('copy-of-copy', 'n-3', [
    { role: 'copies', target: { type: 'notes.note', id: 'n-2' } },
  ]);

  await seedDamagedClear(ctx.store, 'copy');

  const traced = await ctx.trace('n-1');

  expect(traced).toStrictEqual({
    events: ['source', 'copy', 'copy-of-copy'],
    subjects: ['n-1', 'n-2', 'n-3'],
  });
});

test('it ends on subjects that copy each other', async () => {
  const ctx = await setupTest();

  await ctx.writeNote('left', 'n-1', [
    { role: 'copies', target: { type: 'notes.note', id: 'n-2' } },
  ]);

  await ctx.writeNote('right', 'n-2', [
    { role: 'copies', target: { type: 'notes.note', id: 'n-1' } },
  ]);

  const traced = await ctx.trace('n-1');

  expect(traced).toStrictEqual({
    events: ['left', 'right'],
    subjects: ['n-1', 'n-2'],
  });
});
