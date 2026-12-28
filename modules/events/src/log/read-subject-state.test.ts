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
    drop: () =>
      store.withWriteTransaction((tx) => log.dropWords(tx, note, { actorID: 'actor-a', atMs: 2 })),
    erase: (why: WhyErased) =>
      store.withWriteTransaction((tx) =>
        log.erase(tx, { subject: note }, { actorID: 'actor-a', atMs: 3, why }),
      ),
    read: () =>
      store.withReadTransaction(async (tx) => ({
        payload: await log.readPayload(tx, 'e-1'),
        state: await log.readSubjectState(tx, note),
        headSeq: await log.readHeadSeq(tx),
      })),
  };
}

test('it reads a subject that nothing erased as present', async () => {
  const ctx = await setupTest();
  const read = await ctx.read();

  expect(read).toStrictEqual({
    payload: { kind: 'present', payload: { text: 'three beds' } },
    state: 'present',
    headSeq: 1,
  });
});

test.each(['forget', 'expiry'] as const)(
  'it reads a subject as erased after an erase for %s',
  async (why) => {
    const ctx = await setupTest();

    await ctx.erase(why);

    const read = await ctx.read();

    expect(read).toStrictEqual({
      payload: { kind: 'erased', erasedAtMs: 3, why },
      state: 'erased',
      headSeq: 2,
    });
  },
);

test('it reads a subject whose words were dropped as present', async () => {
  const ctx = await setupTest();

  await ctx.drop();

  const read = await ctx.read();

  expect(read).toStrictEqual({
    payload: { kind: 'erased', erasedAtMs: 2, why: 'dropped' },
    state: 'present',
    headSeq: 2,
  });
});

test('it reads a subject as erased when a forget takes over its dropped words', async () => {
  const ctx = await setupTest();

  await ctx.drop();
  await ctx.erase('forget');

  const read = await ctx.read();

  expect(read).toStrictEqual({
    payload: { kind: 'erased', erasedAtMs: 2, why: 'forget' },
    state: 'erased',
    headSeq: 3,
  });
});

test.each(['forget', 'expiry'] as const)(
  'it reads the same after an erase for %s that follows a forget, which writes nothing',
  async (why) => {
    const ctx = await setupTest();

    await ctx.erase('forget');
    await ctx.erase(why);

    const read = await ctx.read();

    expect(read).toStrictEqual({
      payload: { kind: 'erased', erasedAtMs: 3, why: 'forget' },
      state: 'erased',
      headSeq: 2,
    });
  },
);
