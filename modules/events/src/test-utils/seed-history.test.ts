import { expect, test } from 'bun:test';
import type { ReadTransaction, WriteTransaction } from '@heynixie/storage';
import { createTestStore } from '@heynixie/storage/test-utils';
import { openLocalKeyRing } from '../crypto/open-local-key-ring.ts';
import { EVENTS_OWNER } from '../log/events-owner.ts';
import { openEventLog } from '../open-event-log.ts';
import { buildOwnedProjections } from '../projections/build-owned-projections.ts';
import { NOTES_OWNER, buildNotesProjection } from './build-notes-projection.ts';
import { seedHistory } from './seed-history.ts';
import type { HistoryRecord } from './seed-history.ts';

async function setupTest() {
  const rootKey = crypto.getRandomValues(new Uint8Array(32));
  const ids = { uuid: () => crypto.getRandomValues(new Uint8Array(16)).toHex() };
  const notes = buildNotesProjection(1);

  const store = await createTestStore([EVENTS_OWNER, NOTES_OWNER]);

  const writer = { keyRing: openLocalKeyRing(rootKey), ids };

  const log = openEventLog({
    ...writer,
    projections: [buildOwnedProjections(NOTES_OWNER, [notes])],
    inMemory: [],
  });

  await store.withWriteTransaction((tx) => log.bindKeyRing(tx));

  const memorySeen: string[] = [];

  const memoryLog = openEventLog({
    keyRing: openLocalKeyRing(rootKey),
    ids,
    projections: [buildOwnedProjections(NOTES_OWNER, [notes])],
    inMemory: [
      {
        name: 'recorder',
        kinds: ['notes.written'],
        apply: (event) => {
          memorySeen.push(`load ${event.eventID}`);
        },
        forget: (event) => {
          memorySeen.push(`forget ${event.eventID}`);
        },
        clear: () => {},
      },
    ],
  });

  return {
    store,
    log,
    memorySeen,
    replayMemoryLog: () => store.withWriteTransaction((tx) => memoryLog.replayInMemory(tx)),
    write: <T>(work: (tx: WriteTransaction) => Promise<T>) => store.withWriteTransaction(work),
    read: <T>(work: (tx: ReadTransaction) => Promise<T>) => store.withReadTransaction(work),
    seed: (records: readonly HistoryRecord[]) =>
      store.withWriteTransaction((tx) => seedHistory(tx, writer, records)),
    readNotes: () =>
      store.withReadTransaction((tx) =>
        NOTES_OWNER.toTables(tx).selectFrom('notes_items').selectAll().orderBy('seq').execute(),
      ),
    readEvents: () => store.withReadTransaction((tx) => log.read(tx, {})),
    countRows: (table: 'events_keys' | 'events_attachments') =>
      store.withReadTransaction(async (tx) => {
        const rows = await EVENTS_OWNER.toTables(tx).selectFrom(table).selectAll().execute();

        return rows.length;
      }),
  };
}

test('it keeps historical IDs, times and references when native appends resume', async () => {
  const ctx = await setupTest();

  await ctx.seed([
    {
      eventID: 'old-1',
      atMs: 100,
      actorID: 'old-actor',
      kind: 'history.owner_message',
      subject: { type: 'history.thread', id: 'main' },
      clear: { stepKey: 'step-1' },
      content: { kind: 'present', payload: { text: 'hello from before' } },
    },
    {
      eventID: 'old-2',
      atMs: 200,
      actorID: 'old-actor',
      kind: 'history.model.reply',
      subject: { type: 'history.thread', id: 'main' },
      references: [{ role: 'parent', target: { type: 'history.event', id: 'old-1' } }],
      content: { kind: 'present', payload: { text: 'reply' } },
    },
  ]);

  const appended = await ctx.write((tx) =>
    ctx.log.append(tx, {
      eventID: 'new-1',
      atMs: 300,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'notes.note', id: 'n-1' },
      payload: {},
    }),
  );

  const events = await ctx.readEvents();

  expect(
    events.map((event) => [event.eventID, event.seq, event.atMs, event.origin, event.references]),
  ).toStrictEqual([
    ['old-1', 1, 100, 'imported', []],
    [
      'old-2',
      2,
      200,
      'imported',
      [{ role: 'parent', target: { type: 'history.event', id: 'old-1' } }],
    ],
    ['new-1', 3, 300, 'native', []],
  ]);

  expect(appended.seq).toBe(3);
});

test('it keeps a seeded event as native when the record says this install wrote it', async () => {
  const ctx = await setupTest();

  await ctx.seed([
    {
      eventID: 'old-1',
      atMs: 100,
      actorID: 'old-actor',
      kind: 'history.note',
      subject: { type: 'history.thread', id: 'main' },
      content: { kind: 'present', payload: {} },
      isNative: true,
    },
  ]);

  const events = await ctx.readEvents();

  expect(events.map((event) => event.origin)).toStrictEqual(['native']);
});

test('it reads sealed history through the normal payload reader', async () => {
  const ctx = await setupTest();

  await ctx.seed([
    {
      eventID: 'old-1',
      atMs: 100,
      actorID: 'old-actor',
      kind: 'history.note',
      subject: { type: 'history.thread', id: 'main' },
      content: {
        kind: 'present',
        payload: { text: 'sealed before' },
      },
    },
  ]);

  const read = await ctx.read(async (tx) => {
    const row = await EVENTS_OWNER.toTables(tx)
      .selectFrom('events_log')
      .select('key_id')
      .where('event_id', '=', 'old-1')
      .executeTakeFirstOrThrow();

    return {
      payload: await ctx.log.readPayload(tx, 'old-1'),
      keyID: row.key_id,
    };
  });

  expect(read).toStrictEqual({
    payload: { kind: 'present', payload: { text: 'sealed before' } },
    keyID: expect.any(String),
  });
});

test('it rejects an invalid erasure time instead of recording an unknown time', async () => {
  const ctx = await setupTest();

  await expect(
    ctx.seed([
      {
        eventID: 'old-erasure',
        atMs: 100,
        actorID: 'old-actor',
        kind: 'history.note',
        subject: { type: 'history.note', id: 'old-note' },
        content: { kind: 'erased', erasedAtMs: Number.NaN },
      },
    ]),
  ).rejects.toThrow('erasedAtMs');
});

test.each([null, 4000])(
  'it reads an erasure at %s without a reason, key, payload or attachments',
  async (erasedAtMs) => {
    const ctx = await setupTest();

    await ctx.seed([
      {
        eventID: 'old-forgotten',
        atMs: 100,
        actorID: 'old-actor',
        kind: 'history.tool_called',
        subject: { type: 'history.thread', id: 'main' },
        shortID: 'h1abc',
        clear: { tool: 'synthetic.send' },
        content: { kind: 'erased', erasedAtMs },
      },
    ]);

    const read = await ctx.read(async (tx) => ({
      envelope: await ctx.log.readEnvelope(tx, 'old-forgotten'),
      payload: await ctx.log.readPayload(tx, 'old-forgotten'),
    }));

    const rows = [await ctx.countRows('events_keys'), await ctx.countRows('events_attachments')];

    expect(read).toStrictEqual({
      envelope: {
        eventID: 'old-forgotten',
        seq: 1,
        atMs: 100,
        actorID: 'old-actor',
        kind: 'history.tool_called',
        subject: { type: 'history.thread', id: 'main' },
        shortID: 'h1abc',
        references: [],
        clear: { tool: 'synthetic.send' },
        origin: 'imported',
        payload: { kind: 'erased', erasedAtMs, why: null },
        attachments: [],
      },
      payload: { kind: 'erased', erasedAtMs, why: null },
    });

    expect(rows).toStrictEqual([0, 0]);
  },
);

test('it replays present and erased history into memory and rebuilds stale tables', async () => {
  const ctx = await setupTest();

  await ctx.write((tx) => ctx.log.syncProjections(tx));

  await ctx.seed([
    {
      eventID: 'old-1',
      atMs: 100,
      actorID: 'old-actor',
      kind: 'notes.written',
      subject: { type: 'notes.note', id: 'n-1' },
      content: { kind: 'present', payload: { text: 'kept' } },
    },
    {
      eventID: 'old-2',
      atMs: 200,
      actorID: 'old-actor',
      kind: 'notes.written',
      subject: { type: 'notes.note', id: 'n-2' },
      clear: { label: 'kept' },
      content: { kind: 'erased', erasedAtMs: null },
    },
  ]);

  await ctx.replayMemoryLog();

  const sync = await ctx.write((tx) => ctx.log.syncProjections(tx));

  expect({ sync, notes: await ctx.readNotes() }).toStrictEqual({
    sync: { kind: 'synced', rebuilt: [{ owner: 'notes', name: 'items', throughSeq: 2 }] },
    notes: [
      { event_id: 'old-1', seq: 1, text: 'kept', label: null },
      { event_id: 'old-2', seq: 2, text: null, label: 'kept' },
    ],
  });

  expect(ctx.memorySeen).toStrictEqual(['load old-1', 'forget old-2']);
});
