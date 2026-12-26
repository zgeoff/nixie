import { expect, test } from 'bun:test';
import type { ReadTransaction, WriteTransaction } from '@heynixie/storage';
import { createTestStore } from '@heynixie/storage/test-utils';
import { openLocalKeyRing } from '../crypto/open-local-key-ring.ts';
import { EVENTS_OWNER } from '../log/events-owner.ts';
import { openEventLog } from '../open-event-log.ts';
import { buildOwnedProjections } from '../projections/build-owned-projections.ts';
import { NOTES_OWNER, buildNotesProjection } from '../test-utils/build-notes-projection.ts';
import type { OwnedProjections } from '../types.ts';
import { importEvents } from './import-events.ts';
import type { ImportRecord } from './import-events.ts';

async function setupTest() {
  const otherRootKey = crypto.getRandomValues(new Uint8Array(32));
  const rootKey = crypto.getRandomValues(new Uint8Array(32));
  const ids = { uuid: () => crypto.randomUUID() };
  const notes = buildNotesProjection(1);

  const store = await createTestStore([EVENTS_OWNER, NOTES_OWNER]);

  const log = openEventLog({
    keyRing: openLocalKeyRing(rootKey),
    ids,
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
    importIntoMemoryLog: (records: readonly ImportRecord[]) =>
      store.withWriteTransaction((tx) => importEvents(tx, memoryLog, records)),
    write: <T>(work: (tx: WriteTransaction) => Promise<T>) => store.withWriteTransaction(work),
    read: <T>(work: (tx: ReadTransaction) => Promise<T>) => store.withReadTransaction(work),
    importBatch: (records: readonly ImportRecord[]) =>
      store.withWriteTransaction((tx) => importEvents(tx, log, records)),
    openLog: (projections: readonly OwnedProjections[]) =>
      openEventLog({ keyRing: openLocalKeyRing(rootKey), ids, projections, inMemory: [] }),
    openOtherLog: (projections: readonly OwnedProjections[]) =>
      openEventLog({
        keyRing: openLocalKeyRing(otherRootKey),
        ids,
        projections: [...projections, buildOwnedProjections(NOTES_OWNER, [notes])],
        inMemory: [],
      }),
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

test('it imports records with their own IDs, times and gapped order, and native appends continue above them', async () => {
  const ctx = await setupTest();

  const imported = await ctx.importBatch([
    {
      eventID: 'old-1',
      seq: 3,
      atMs: 100,
      actorID: 'old-actor',
      kind: 'history.owner_message',
      subject: { type: 'history.thread', id: 'main' },
      clear: { stepKey: 'step-1' },
      content: { kind: 'present', payload: { text: 'hello from before' } },
    },
    {
      eventID: 'old-2',
      seq: 7,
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

  expect(imported).toStrictEqual({ kind: 'imported', imported: 2, skipped: 0 });

  const events = await ctx.readEvents();

  expect(
    events.map((event) => [event.eventID, event.seq, event.atMs, event.origin, event.references]),
  ).toStrictEqual([
    ['old-1', 3, 100, 'imported', []],
    [
      'old-2',
      7,
      200,
      'imported',
      [{ role: 'parent', target: { type: 'history.event', id: 'old-1' } }],
    ],
    ['new-1', 8, 300, 'native', []],
  ]);

  expect(appended.seq).toBe(8);
});

test('it re-seals an imported payload and attachments so they read back through the normal path', async () => {
  const ctx = await setupTest();

  await ctx.importBatch([
    {
      eventID: 'old-1',
      atMs: 100,
      actorID: 'old-actor',
      kind: 'history.note',
      subject: { type: 'history.thread', id: 'main' },
      content: {
        kind: 'present',
        payload: { text: 'sealed before' },
        keyID: '6a1f7c1e-0000-4000-8000-000000000001',
        attachments: [{ attachmentID: 'old-1:0', bytes: new Uint8Array([9, 8, 7]) }],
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
      attachment: await ctx.log.readAttachment(tx, 'old-1:0'),
      keyID: row.key_id,
    };
  });

  expect(read).toStrictEqual({
    payload: { kind: 'present', payload: { text: 'sealed before' } },
    attachment: { kind: 'present', bytes: new Uint8Array([9, 8, 7]) },
    keyID: '6a1f7c1e-0000-4000-8000-000000000001',
  });
});

test('it imports an already erased record as erased, with no key, payload or attachment rows', async () => {
  const ctx = await setupTest();

  await ctx.importBatch([
    {
      eventID: 'old-forgotten',
      atMs: 100,
      actorID: 'old-actor',
      kind: 'history.tool_called',
      subject: { type: 'history.thread', id: 'main' },
      shortID: 'h1abc',
      clear: { tool: 'synthetic.send' },
      content: { kind: 'erased', erasedAtMs: null },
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
      payload: { kind: 'erased', erasedAtMs: null, why: null },
      attachments: [],
    },
    payload: { kind: 'erased', erasedAtMs: null, why: null },
  });

  expect(rows).toStrictEqual([0, 0]);
});

test('it applies imported events to the projections that list their kind', async () => {
  const ctx = await setupTest();

  await ctx.importBatch([
    {
      eventID: 'old-1',
      atMs: 1,
      actorID: 'old-actor',
      kind: 'notes.written',
      subject: { type: 'notes.note', id: 'n-1' },
      content: { kind: 'present', payload: { text: 'imported note' } },
    },
  ]);

  const notesAgain = await ctx.readNotes();

  expect(notesAgain).toStrictEqual([
    { event_id: 'old-1', seq: 1, text: 'imported note', label: null },
  ]);
});

test('it skips a batch it already imported, changing nothing', async () => {
  const ctx = await setupTest();

  const batch: ImportRecord[] = [
    {
      eventID: 'old-1',
      seq: 4,
      atMs: 1,
      actorID: 'old-actor',
      kind: 'history.note',
      subject: { type: 'history.thread', id: 'main' },
      content: {
        kind: 'present',
        payload: { second: 2, first: 1 },
        attachments: [{ attachmentID: 'x', bytes: new Uint8Array([1]) }],
      },
    },
    {
      eventID: 'old-2',
      atMs: 2,
      actorID: 'old-actor',
      kind: 'history.note',
      subject: { type: 'history.thread', id: 'main' },
      content: { kind: 'erased', erasedAtMs: 5 },
    },
  ];

  await ctx.importBatch(batch);

  const again = await ctx.importBatch(batch);

  expect(again).toStrictEqual({ kind: 'imported', imported: 0, skipped: 2 });

  const events = await ctx.readEvents();

  expect(events.map((event) => event.seq)).toStrictEqual([4, 5]);
});

test.each<[string, Partial<ImportRecord>]>([
  ['payload', { content: { kind: 'present', payload: { text: 'changed' } } }],
  ['timestamp', { atMs: 999 }],
  ['kind', { kind: 'history.other' }],
  ['erasure', { content: { kind: 'erased', erasedAtMs: 1 } }],
])(
  'it refuses a record whose %s differs from the one already imported',
  async (difference, change) => {
    const ctx = await setupTest();

    const record: ImportRecord = {
      eventID: 'old-1',
      atMs: 1,
      actorID: 'old-actor',
      kind: 'history.note',
      subject: { type: 'history.thread', id: 'main' },
      content: { kind: 'present', payload: { text: 'original' } },
    };

    await ctx.importBatch([record]);

    const result = await ctx.importBatch([{ ...record, ...change }]);

    expect(result).toStrictEqual({
      kind: 'refused',
      reason: 'conflict',
      eventID: 'old-1',
      detail: `event old-1 is already in the log with a different ${difference}`,
    });
  },
);

test('it refuses a seq at or below the log head and keeps none of the batch', async () => {
  const ctx = await setupTest();

  const result = await ctx.importBatch([
    {
      eventID: 'old-1',
      seq: 5,
      atMs: 1,
      actorID: 'old-actor',
      kind: 'notes.written',
      subject: { type: 'notes.note', id: 'n-1' },
      content: { kind: 'present', payload: { text: 'first' } },
    },
    {
      eventID: 'old-2',
      seq: 5,
      atMs: 2,
      actorID: 'old-actor',
      kind: 'history.note',
      subject: { type: 'history.thread', id: 'main' },
      content: { kind: 'present', payload: {} },
    },
  ]);

  expect(result).toStrictEqual({
    kind: 'refused',
    reason: 'out-of-order',
    eventID: 'old-2',
    detail: "seq 5 is not above the log's last seq 5",
  });

  expect({ events: await ctx.readEvents(), notes: await ctx.readNotes() }).toStrictEqual({
    events: [],
    notes: [],
  });
});

test('it refuses to import once the log holds an event from a running host', async () => {
  const ctx = await setupTest();

  await ctx.write((tx) =>
    ctx.log.append(tx, {
      eventID: 'live-1',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'notes.note', id: 'n-1' },
      payload: {},
    }),
  );

  const result = await ctx.importBatch([
    {
      eventID: 'old-1',
      atMs: 1,
      actorID: 'old-actor',
      kind: 'history.note',
      subject: { type: 'history.thread', id: 'main' },
      content: { kind: 'present', payload: {} },
    },
  ]);

  expect(result).toMatchObject({ kind: 'refused', reason: 'native-events', eventID: 'live-1' });
});

test.each<[string, Partial<ImportRecord>, string]>([
  ['a kind the log reserves', { kind: 'events.erased' }, 'reserved-kind'],
  ['a malformed kind', { kind: 'History Note' }, 'invalid'],
  ['a seq below 1', { seq: 0 }, 'invalid'],
  ['a seq that leaves native events no room', { seq: Number.MAX_SAFE_INTEGER }, 'invalid'],
  ['an empty actor', { actorID: '' }, 'invalid'],
  ['a fractional erasure time', { content: { kind: 'erased', erasedAtMs: 1.5 } }, 'invalid'],
])('it refuses a record with %s', async (_name, change, reason) => {
  const ctx = await setupTest();

  const record: ImportRecord = {
    eventID: 'old-1',
    atMs: 1,
    actorID: 'old-actor',
    kind: 'history.note',
    subject: { type: 'history.thread', id: 'main' },
    content: { kind: 'present', payload: {} },
    ...change,
  };

  const result = await ctx.importBatch([record]);

  expect(result).toMatchObject({ kind: 'refused', reason, eventID: 'old-1' });
});

test('it refuses a record whose content kind it does not know', async () => {
  const ctx = await setupTest();

  const content: unknown = { kind: 'unknown', erasedAtMs: null };

  const record: ImportRecord = {
    eventID: 'old-1',
    atMs: 1,
    actorID: 'old-actor',
    kind: 'history.note',
    subject: { type: 'history.thread', id: 'main' },
    content: { kind: 'present', payload: {} },
  };

  // A source system's records reach the importer untyped, so the content can be any shape.
  const result = await ctx.importBatch([Object.assign(record, { content })]);

  expect(result).toStrictEqual({
    kind: 'refused',
    reason: 'invalid',
    eventID: 'old-1',
    detail: "set content.kind to 'present' or 'erased'",
  });
});

test('it refuses to import under a key ring the staged store was not bound to', async () => {
  const ctx = await setupTest();

  const other = ctx.openOtherLog([]);

  await expect(
    ctx.write((tx) =>
      importEvents(tx, other, [
        {
          eventID: 'old-1',
          atMs: 1,
          actorID: 'old-actor',
          kind: 'history.note',
          subject: { type: 'history.thread', id: 'main' },
          content: { kind: 'present', payload: {} },
        },
      ]),
    ),
  ).rejects.toThrow('the key ring is not the one this log was bound to');
});

test('it forgets an erased record in the projections as it imports it, as a rebuild would', async () => {
  const ctx = await setupTest();

  await ctx.write((tx) => ctx.log.syncProjections(tx));

  await ctx.importBatch([
    {
      eventID: 'old-1',
      atMs: 1,
      actorID: 'old-actor',
      kind: 'notes.written',
      subject: { type: 'notes.note', id: 'n-1' },
      clear: { label: 'kept' },
      content: { kind: 'erased', erasedAtMs: null },
    },
  ]);

  const notesAgain = await ctx.readNotes();

  expect(notesAgain).toStrictEqual([{ event_id: 'old-1', seq: 1, text: null, label: 'kept' }]);
});

test('it refuses a new record that reuses a source key ID already in the log', async () => {
  const ctx = await setupTest();

  const record: ImportRecord = {
    eventID: 'old-1',
    atMs: 1,
    actorID: 'old-actor',
    kind: 'history.note',
    subject: { type: 'history.thread', id: 'main' },
    content: { kind: 'present', payload: {}, keyID: 'source-key-1' },
  };

  await ctx.importBatch([record]);

  const result = await ctx.importBatch([{ ...record, eventID: 'old-2' }]);

  expect(result).toStrictEqual({
    kind: 'refused',
    reason: 'conflict',
    eventID: 'old-2',
    detail: 'key source-key-1 already belongs to another event in the log',
  });
});

test('it refuses a rerun whose source key ID differs from the one stored', async () => {
  const ctx = await setupTest();

  const record: ImportRecord = {
    eventID: 'old-1',
    atMs: 1,
    actorID: 'old-actor',
    kind: 'history.note',
    subject: { type: 'history.thread', id: 'main' },
    content: { kind: 'present', payload: {}, keyID: 'source-key-1' },
  };

  await ctx.importBatch([record]);

  const rerun = await ctx.importBatch([
    { ...record, content: { kind: 'present', payload: {}, keyID: 'source-key-2' } },
  ]);

  expect(rerun).toStrictEqual({
    kind: 'refused',
    reason: 'conflict',
    eventID: 'old-1',
    detail: 'event old-1 is already in the log with a different key ID',
  });
});

test.each([
  ['content that is null', { content: null }, 'set content to an object'],
  [
    'a key ID that is a number',
    { content: { kind: 'present', payload: {}, keyID: 42 } },
    'set keyID to a non-empty string, or leave it out',
  ],
])('it refuses a record with %s', async (_name, change, detail) => {
  const ctx = await setupTest();

  const record: ImportRecord = {
    eventID: 'old-1',
    atMs: 1,
    actorID: 'old-actor',
    kind: 'history.note',
    subject: { type: 'history.thread', id: 'main' },
    content: { kind: 'present', payload: {} },
  };

  const untypedChange: unknown = change;

  // A source system's records reach the importer untyped, so a field can hold any value.
  const result = await ctx.importBatch([Object.assign(record, untypedChange)]);

  expect(result).toStrictEqual({ kind: 'refused', reason: 'invalid', eventID: 'old-1', detail });
});

test('it skips a rerun whose payload keys differ only in order, including keys that look alike', async () => {
  const ctx = await setupTest();

  const composed = 'caf\u00E9';
  const decomposed = 'cafe\u0301';

  const record: ImportRecord = {
    eventID: 'old-1',
    atMs: 1,
    actorID: 'old-actor',
    kind: 'history.note',
    subject: { type: 'history.thread', id: 'main' },
    content: {
      kind: 'present',
      payload: Object.fromEntries([
        [composed, 1],
        [decomposed, 2],
      ]),
    },
  };

  await ctx.importBatch([record]);

  const rerun = await ctx.importBatch([
    {
      ...record,
      content: {
        kind: 'present',
        payload: Object.fromEntries([
          [decomposed, 2],
          [composed, 1],
        ]),
      },
    },
  ]);

  expect(rerun).toStrictEqual({ kind: 'imported', imported: 0, skipped: 1 });
});

test.each([
  ['a seq at the cap', [{ seq: 2 ** 48 }]],
  ['a record with no seq after one just below the cap', [{ seq: 2 ** 48 - 1 }, {}]],
])('it refuses %s, so native events keep room above the import', async (_name, seqs) => {
  const ctx = await setupTest();

  const records: ImportRecord[] = seqs.map((seq, index) => ({
    eventID: `old-${index}`,
    atMs: 1,
    actorID: 'old-actor',
    kind: 'history.note',
    subject: { type: 'history.thread', id: 'main' },
    content: { kind: 'present', payload: {} },
    ...seq,
  }));

  const result = await ctx.importBatch(records);

  expect(result).toMatchObject({ kind: 'refused', reason: 'invalid' });

  const eventsAgain = await ctx.readEvents();

  expect(eventsAgain).toStrictEqual([]);
});

test('it refuses a record that reuses an attachment ID another record holds', async () => {
  const ctx = await setupTest();

  const records = ['old-1', 'old-2'].map((eventID): ImportRecord => ({
    eventID,
    atMs: 1,
    actorID: 'old-actor',
    kind: 'history.note',
    subject: { type: 'history.thread', id: 'main' },
    content: {
      kind: 'present',
      payload: {},
      attachments: [{ attachmentID: 'shared', bytes: new Uint8Array([1]) }],
    },
  }));

  const result = await ctx.importBatch(records);

  expect(result).toStrictEqual({
    kind: 'refused',
    reason: 'conflict',
    eventID: 'old-2',
    detail: 'attachment shared already belongs to another event in the log',
  });
});

test('it refuses a record whose payload refers to itself', async () => {
  const ctx = await setupTest();

  const payload: Record<string, unknown> = {};

  const record: ImportRecord = {
    eventID: 'old-1',
    atMs: 1,
    actorID: 'old-actor',
    kind: 'history.note',
    subject: { type: 'history.thread', id: 'main' },
    content: { kind: 'present', payload: {} },
  };

  payload['self'] = payload;

  // A source system's records reach the importer untyped, so a payload can hold a cycle.
  const result = await ctx.importBatch([
    Object.assign(record, { content: { kind: 'present', payload } }),
  ]);

  expect(result).toMatchObject({ kind: 'refused', reason: 'invalid', eventID: 'old-1' });
});

test('it skips an identical retry of a record whose subject carries an extra property', async () => {
  const ctx = await setupTest();

  const subject: unknown = { type: 'history.thread', id: 'main', label: 'extra' };

  const record: ImportRecord = {
    eventID: 'old-1',
    atMs: 1,
    actorID: 'old-actor',
    kind: 'history.note',
    subject: { type: 'history.thread', id: 'main' },
    content: { kind: 'present', payload: {} },
  };

  // A source system's records reach the importer untyped, so a subject can carry more fields.
  const untyped = Object.assign(record, { subject });

  await ctx.importBatch([untyped]);

  const result = await ctx.importBatch([untyped]);

  expect(result).toStrictEqual({ kind: 'imported', imported: 0, skipped: 1 });
});

test('it rebuilds a projection at the next sync when it was absent while its kind was imported', async () => {
  const ctx = await setupTest();

  const withoutNotes = ctx.openLog([]);

  await ctx.write((tx) => ctx.log.syncProjections(tx));

  await ctx.write((tx) =>
    importEvents(tx, withoutNotes, [
      {
        eventID: 'old-1',
        atMs: 1,
        actorID: 'old-actor',
        kind: 'notes.written',
        subject: { type: 'notes.note', id: 'n-1' },
        content: { kind: 'present', payload: { text: 'imported while absent' } },
      },
    ]),
  );

  const sync = await ctx.write((tx) => ctx.log.syncProjections(tx));

  expect({ sync, notes: await ctx.readNotes() }).toStrictEqual({
    sync: { kind: 'synced', rebuilt: [{ owner: 'notes', name: 'items', throughSeq: 1 }] },
    notes: [{ event_id: 'old-1', seq: 1, text: 'imported while absent', label: null }],
  });
});

test('it refuses a record whose short ID another subject already holds, and keeps none of the batch', async () => {
  const ctx = await setupTest();

  const records: ImportRecord[] = ['main', 'side'].map((threadID, index) => ({
    eventID: `old-${index}`,
    atMs: 1,
    actorID: 'old-actor',
    kind: 'history.note',
    subject: { type: 'history.thread', id: threadID },
    shortID: 'h1abc',
    content: { kind: 'present', payload: {} },
  }));

  expect({ result: await ctx.importBatch(records), events: await ctx.readEvents() }).toStrictEqual({
    result: {
      kind: 'refused',
      reason: 'conflict',
      eventID: 'old-1',
      detail: 'short ID h1abc clashes with h1abc on history.thread main',
    },
    events: [],
  });
});

test.each<[string, Partial<ImportRecord>]>([
  ['short ID', { shortID: 'h9zzz' }],
  ['clear fields', { clear: { state: 'changed' } }],
])(
  'it refuses a rerun whose %s differs from the one already imported',
  async (difference, change) => {
    const ctx = await setupTest();

    const record: ImportRecord = {
      eventID: 'old-1',
      atMs: 1,
      actorID: 'old-actor',
      kind: 'history.note',
      subject: { type: 'history.thread', id: 'main' },
      shortID: 'h1abc',
      clear: { state: 'open' },
      content: { kind: 'present', payload: {} },
    };

    await ctx.importBatch([record]);

    const result = await ctx.importBatch([{ ...record, ...change }]);

    expect(result).toStrictEqual({
      kind: 'refused',
      reason: 'conflict',
      eventID: 'old-1',
      detail: `event old-1 is already in the log with a different ${difference}`,
    });
  },
);

test('it feeds memory projections the imported records after the import commits', async () => {
  const ctx = await setupTest();

  await ctx.replayMemoryLog();

  await ctx.importIntoMemoryLog([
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
      content: { kind: 'erased', erasedAtMs: null },
    },
  ]);

  expect(ctx.memorySeen).toStrictEqual(['load old-1', 'forget old-2']);
});
