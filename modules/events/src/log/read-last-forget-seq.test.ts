import { expect, test } from 'bun:test';
import { createTestStore } from '@heynixie/storage/test-utils';
import { openLocalKeyRing } from '../crypto/open-local-key-ring.ts';
import { openEventLog } from '../open-event-log.ts';
import { buildOwnedProjections } from '../projections/build-owned-projections.ts';
import { NOTES_OWNER, buildNotesProjection } from '../test-utils/build-notes-projection.ts';
import type { WhyErased } from '../types.ts';
import { EVENTS_OWNER } from './events-owner.ts';

async function setupTest() {
  const note = { type: 'notes.note', id: 'n-1' };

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

    await log.append(tx, {
      eventID: 'e-1',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: note,
      payload: { text: 'three beds' },
    });
  });

  return {
    store,
    drop: () =>
      store.withWriteTransaction((tx) => log.dropWords(tx, note, { actorID: 'actor-a', atMs: 2 })),
    erase: (why: WhyErased) =>
      store.withWriteTransaction((tx) =>
        log.erase(tx, { subject: note }, { actorID: 'actor-a', atMs: 3, why }),
      ),
    readFor: (types: readonly string[]) =>
      store.withReadTransaction((tx) => log.readLastForgetSeq(tx, types)),
    read: () =>
      store.withReadTransaction(async (tx) => ({
        lastForgetSeq: await log.readLastForgetSeq(tx),
        payload: await log.readPayload(tx, 'e-1'),
        state: await log.readSubjectState(tx, note),
        headSeq: await log.readHeadSeq(tx),
      })),
  };
}

test('it reads 0 when nothing was ever forgotten', async () => {
  const ctx = await setupTest();
  const read = await ctx.read();

  expect(read).toStrictEqual({
    lastForgetSeq: 0,
    payload: { kind: 'present', payload: { text: 'three beds' } },
    state: 'present',
    headSeq: 1,
  });
});

test('it reads the seq of the record of a forget', async () => {
  const ctx = await setupTest();

  await ctx.erase('forget');

  const read = await ctx.read();

  expect(read).toStrictEqual({
    lastForgetSeq: 2,
    payload: { kind: 'erased', erasedAtMs: 3, why: 'forget' },
    state: 'erased',
    headSeq: 2,
  });
});

test('it skips forgets of other subject types', async () => {
  const ctx = await setupTest();

  await ctx.erase('forget');

  const unrelated = await ctx.readFor(['notes.folder']);
  const related = await ctx.readFor(['notes.folder', 'notes.note']);

  expect({ unrelated, related }).toStrictEqual({ unrelated: 0, related: 2 });
});

test('it stays where it was after an expiry', async () => {
  const ctx = await setupTest();

  await ctx.erase('expiry');

  const read = await ctx.read();

  expect(read).toStrictEqual({
    lastForgetSeq: 0,
    payload: { kind: 'erased', erasedAtMs: 3, why: 'expiry' },
    state: 'erased',
    headSeq: 2,
  });
});

test('it stays where it was after a drop, which leaves the subject present', async () => {
  const ctx = await setupTest();

  await ctx.drop();

  const read = await ctx.read();

  expect(read).toStrictEqual({
    lastForgetSeq: 0,
    payload: { kind: 'erased', erasedAtMs: 2, why: 'dropped' },
    state: 'present',
    headSeq: 2,
  });
});

test('it moves when a forget takes over dropped words, which then read as forgotten', async () => {
  const ctx = await setupTest();

  await ctx.drop();
  await ctx.erase('forget');

  const read = await ctx.read();

  expect(read).toStrictEqual({
    lastForgetSeq: 3,
    payload: { kind: 'erased', erasedAtMs: 2, why: 'forget' },
    state: 'erased',
    headSeq: 3,
  });
});

test.each(['forget', 'expiry'] as const)(
  'it stays where it was when an erase for %s follows a forget, and writes nothing',
  async (why) => {
    const ctx = await setupTest();

    await ctx.erase('forget');
    await ctx.erase(why);

    const read = await ctx.read();

    expect(read).toStrictEqual({
      lastForgetSeq: 2,
      payload: { kind: 'erased', erasedAtMs: 3, why: 'forget' },
      state: 'erased',
      headSeq: 2,
    });
  },
);

test('it reads one row, however many forgets came before', async () => {
  const ctx = await setupTest();

  await ctx.erase('forget');

  const statements = ctx.store.recordStatements();

  await ctx.read();

  const reads = statements.filter((statement) => statement.sql.includes('events_last_forget'));

  expect(reads.map((statement) => statement.sql)).toStrictEqual([
    'select "seq" from "events_last_forget" where "id" = ?',
  ]);
});
