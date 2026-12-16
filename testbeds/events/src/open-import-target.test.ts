import { expect, test } from 'bun:test';
import { openEventLog, openLocalKeyRing } from '@heynixie/events';
import { importEvents } from '@heynixie/events/import';
import type { ImportRecord } from '@heynixie/events/import';
import { NOTES_SCHEMA, buildNotesProjection } from './build-notes-projection.ts';
import { openImportTarget } from './open-import-target.ts';
import { readCell } from './read-cell.ts';

function setupTest() {
  const notes = buildNotesProjection('1');

  return { ...openImportTarget([notes], [NOTES_SCHEMA]), notes };
}

test('it imports records with their own IDs, times and gapped order, and native appends continue above them', () => {
  const ctx = setupTest();

  const imported = ctx.importBatch([
    {
      eventID: 'old-1',
      seq: 3,
      atMs: 100,
      actorID: 'old-actor',
      kind: 'history.owner_message',
      subject: { type: 'thread', id: 'main' },
      open: { stepKey: 'step-1' },
      content: { kind: 'present', payload: { text: 'hello from before' } },
    },
    {
      eventID: 'old-2',
      seq: 7,
      atMs: 200,
      actorID: 'old-actor',
      kind: 'history.model.reply',
      subject: { type: 'thread', id: 'main' },
      references: [{ role: 'parent', target: { type: 'event', id: 'old-1' } }],
      content: { kind: 'present', payload: { text: 'reply' } },
    },
  ]);

  const appended = ctx.store.transaction((sql) =>
    ctx.log.append(sql, {
      eventID: 'new-1',
      atMs: 300,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'note', id: 'n-1' },
      payload: {},
    }),
  );

  expect(imported).toStrictEqual({ kind: 'imported', imported: 2, skipped: 0 });

  expect(
    ctx.store.transaction((sql) =>
      ctx.log
        .read(sql, {})
        .map((event) => [event.eventID, event.seq, event.atMs, event.origin, event.references]),
    ),
  ).toStrictEqual([
    ['old-1', 3, 100, 'imported', []],
    ['old-2', 7, 200, 'imported', [{ role: 'parent', target: { type: 'event', id: 'old-1' } }]],
    ['new-1', 8, 300, 'native', []],
  ]);

  expect(appended.seq).toBe(8);
});

test('it re-seals an imported payload and attachments so they read back through the normal path', () => {
  const ctx = setupTest();

  ctx.importBatch([
    {
      eventID: 'old-1',
      atMs: 100,
      actorID: 'old-actor',
      kind: 'history.note',
      subject: { type: 'thread', id: 'main' },
      content: {
        kind: 'present',
        payload: { text: 'sealed before' },
        keyID: '6a1f7c1e-0000-4000-8000-000000000001',
        attachments: [{ attachmentID: 'old-1:0', bytes: new Uint8Array([9, 8, 7]) }],
      },
    },
  ]);

  const read = ctx.store.transaction((sql) => ({
    payload: ctx.log.readPayload(sql, 'old-1'),
    attachment: ctx.log.readAttachment(sql, 'old-1:0'),
    keyID: readCell(sql, "SELECT key_id FROM events_log WHERE event_id = 'old-1'"),
  }));

  expect(read).toStrictEqual({
    payload: { kind: 'present', payload: { text: 'sealed before' } },
    attachment: { kind: 'present', bytes: new Uint8Array([9, 8, 7]) },
    keyID: '6a1f7c1e-0000-4000-8000-000000000001',
  });
});

test('it imports an already erased record as erased, with no key, payload or attachment rows', () => {
  const ctx = setupTest();

  ctx.importBatch([
    {
      eventID: 'old-forgotten',
      atMs: 100,
      actorID: 'old-actor',
      kind: 'history.tool_called',
      subject: { type: 'thread', id: 'main' },
      open: { tool: 'synthetic.send' },
      content: { kind: 'erased', erasedAtMs: null },
    },
  ]);

  const read = ctx.store.transaction((sql) => ({
    envelope: ctx.log.readEvent(sql, 'old-forgotten'),
    payload: ctx.log.readPayload(sql, 'old-forgotten'),
    rows: ['events_keys', 'events_attachments'].map((table) =>
      readCell(sql, `SELECT COUNT(*) FROM ${table}`),
    ),
  }));

  expect(read).toStrictEqual({
    envelope: {
      eventID: 'old-forgotten',
      seq: 1,
      atMs: 100,
      actorID: 'old-actor',
      kind: 'history.tool_called',
      subject: { type: 'thread', id: 'main' },
      references: [],
      open: { tool: 'synthetic.send' },
      origin: 'imported',
      payload: { kind: 'erased', erasedAtMs: null },
      attachments: [],
    },
    payload: { kind: 'erased', erasedAtMs: null },
    rows: [0, 0],
  });
});

test('it applies imported events to the projections that list their kind', () => {
  const ctx = setupTest();

  ctx.importBatch([
    {
      eventID: 'old-1',
      atMs: 1,
      actorID: 'old-actor',
      kind: 'notes.written',
      subject: { type: 'note', id: 'n-1' },
      content: { kind: 'present', payload: { text: 'imported note' } },
    },
  ]);

  expect(ctx.store.transaction((sql) => ctx.notes.readNotes(sql))).toStrictEqual([
    { event_id: 'old-1', seq: 1, text: 'imported note', label: null },
  ]);
});

test('it skips a batch it already imported, changing nothing', () => {
  const ctx = setupTest();

  const batch: ImportRecord[] = [
    {
      eventID: 'old-1',
      seq: 4,
      atMs: 1,
      actorID: 'old-actor',
      kind: 'history.note',
      subject: { type: 'thread', id: 'main' },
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
      subject: { type: 'thread', id: 'main' },
      content: { kind: 'erased', erasedAtMs: 5 },
    },
  ];

  ctx.importBatch(batch);

  const again = ctx.importBatch(batch);

  expect(again).toStrictEqual({ kind: 'imported', imported: 0, skipped: 2 });

  expect(
    ctx.store.transaction((sql) => ctx.log.read(sql, {}).map((event) => event.seq)),
  ).toStrictEqual([4, 5]);
});

test.each<[string, Partial<ImportRecord>]>([
  ['payload', { content: { kind: 'present', payload: { text: 'changed' } } }],
  ['timestamp', { atMs: 999 }],
  ['kind', { kind: 'history.other' }],
  ['erasure', { content: { kind: 'erased', erasedAtMs: 1 } }],
])('it refuses a record whose %s differs from the one already imported', (difference, change) => {
  const ctx = setupTest();

  const record: ImportRecord = {
    eventID: 'old-1',
    atMs: 1,
    actorID: 'old-actor',
    kind: 'history.note',
    subject: { type: 'thread', id: 'main' },
    content: { kind: 'present', payload: { text: 'original' } },
  };

  ctx.importBatch([record]);

  const result = ctx.importBatch([{ ...record, ...change }]);

  expect(result).toStrictEqual({
    kind: 'refused',
    reason: 'conflict',
    eventID: 'old-1',
    detail: `event old-1 is already in the log with a different ${difference}`,
  });
});

test('it refuses a seq at or below the log head and keeps none of the batch', () => {
  const ctx = setupTest();

  const result = ctx.importBatch([
    {
      eventID: 'old-1',
      seq: 5,
      atMs: 1,
      actorID: 'old-actor',
      kind: 'notes.written',
      subject: { type: 'note', id: 'n-1' },
      content: { kind: 'present', payload: { text: 'first' } },
    },
    {
      eventID: 'old-2',
      seq: 5,
      atMs: 2,
      actorID: 'old-actor',
      kind: 'history.note',
      subject: { type: 'thread', id: 'main' },
      content: { kind: 'present', payload: {} },
    },
  ]);

  expect(result).toStrictEqual({
    kind: 'refused',
    reason: 'out-of-order',
    eventID: 'old-2',
    detail: "seq 5 is not above the log's last seq 5",
  });

  expect(
    ctx.store.transaction((sql) => ({
      events: ctx.log.read(sql, {}),
      notes: ctx.notes.readNotes(sql),
    })),
  ).toStrictEqual({ events: [], notes: [] });
});

test('it refuses to import once the log holds an event from a running host', () => {
  const ctx = setupTest();

  ctx.store.transaction((sql) =>
    ctx.log.append(sql, {
      eventID: 'live-1',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'note', id: 'n-1' },
      payload: {},
    }),
  );

  const result = ctx.importBatch([
    {
      eventID: 'old-1',
      atMs: 1,
      actorID: 'old-actor',
      kind: 'history.note',
      subject: { type: 'thread', id: 'main' },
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
])('it refuses a record with %s', (_name, change, reason) => {
  const ctx = setupTest();

  const record: ImportRecord = {
    eventID: 'old-1',
    atMs: 1,
    actorID: 'old-actor',
    kind: 'history.note',
    subject: { type: 'thread', id: 'main' },
    content: { kind: 'present', payload: {} },
    ...change,
  };

  const result = ctx.importBatch([record]);

  expect(result).toMatchObject({ kind: 'refused', reason, eventID: 'old-1' });
});

test('it refuses a record whose content kind it does not know', () => {
  const ctx = setupTest();
  const content: unknown = { kind: 'unknown', erasedAtMs: null };

  const record: ImportRecord = {
    eventID: 'old-1',
    atMs: 1,
    actorID: 'old-actor',
    kind: 'history.note',
    subject: { type: 'thread', id: 'main' },
    content: { kind: 'present', payload: {} },
  };

  // A source system's records reach the importer untyped, so the content can be any shape.
  const result = ctx.importBatch([Object.assign(record, { content })]);

  expect(result).toStrictEqual({
    kind: 'refused',
    reason: 'invalid',
    eventID: 'old-1',
    detail: "set content.kind to 'present' or 'erased'",
  });
});

test('it refuses to import under a key ring the staged store was not bound to', () => {
  const ctx = setupTest();
  const otherKey = crypto.getRandomValues(new Uint8Array(32));
  const other = openEventLog({ keyRing: openLocalKeyRing(otherKey), projections: [ctx.notes] });

  expect(() =>
    ctx.store.transaction((sql) =>
      importEvents(sql, other, [
        {
          eventID: 'old-1',
          atMs: 1,
          actorID: 'old-actor',
          kind: 'history.note',
          subject: { type: 'thread', id: 'main' },
          content: { kind: 'present', payload: {} },
        },
      ]),
    ),
  ).toThrow('the key ring is not the one this log was bound to');
});

test('it forgets an erased record in the projections as it imports it, as a rebuild would', () => {
  const ctx = setupTest();

  ctx.store.transaction((sql) => ctx.log.syncProjections(sql));

  ctx.importBatch([
    {
      eventID: 'old-1',
      atMs: 1,
      actorID: 'old-actor',
      kind: 'notes.written',
      subject: { type: 'note', id: 'n-1' },
      open: { label: 'kept' },
      content: { kind: 'erased', erasedAtMs: null },
    },
  ]);

  expect(ctx.store.transaction((sql) => ctx.notes.readNotes(sql))).toStrictEqual([
    { event_id: 'old-1', seq: 1, text: null, label: 'kept' },
  ]);
});

test('it refuses a new record that reuses a source key ID already in the log', () => {
  const ctx = setupTest();

  const record: ImportRecord = {
    eventID: 'old-1',
    atMs: 1,
    actorID: 'old-actor',
    kind: 'history.note',
    subject: { type: 'thread', id: 'main' },
    content: { kind: 'present', payload: {}, keyID: 'source-key-1' },
  };

  ctx.importBatch([record]);

  expect(ctx.importBatch([{ ...record, eventID: 'old-2' }])).toStrictEqual({
    kind: 'refused',
    reason: 'conflict',
    eventID: 'old-2',
    detail: 'key source-key-1 already belongs to another event in the log',
  });
});

test('it refuses a rerun whose source key ID differs from the one stored', () => {
  const ctx = setupTest();

  const record: ImportRecord = {
    eventID: 'old-1',
    atMs: 1,
    actorID: 'old-actor',
    kind: 'history.note',
    subject: { type: 'thread', id: 'main' },
    content: { kind: 'present', payload: {}, keyID: 'source-key-1' },
  };

  ctx.importBatch([record]);

  const rerun = ctx.importBatch([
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
])('it refuses a record with %s', (_name, change, detail) => {
  const ctx = setupTest();

  const record: ImportRecord = {
    eventID: 'old-1',
    atMs: 1,
    actorID: 'old-actor',
    kind: 'history.note',
    subject: { type: 'thread', id: 'main' },
    content: { kind: 'present', payload: {} },
  };

  const untypedChange: unknown = change;

  // A source system's records reach the importer untyped, so a field can hold any value.
  const result = ctx.importBatch([Object.assign(record, untypedChange)]);

  expect(result).toStrictEqual({ kind: 'refused', reason: 'invalid', eventID: 'old-1', detail });
});

test('it skips a rerun whose payload keys differ only in order, including keys that look alike', () => {
  const ctx = setupTest();
  const composed = 'caf\u00E9';
  const decomposed = 'cafe\u0301';

  const record: ImportRecord = {
    eventID: 'old-1',
    atMs: 1,
    actorID: 'old-actor',
    kind: 'history.note',
    subject: { type: 'thread', id: 'main' },
    content: {
      kind: 'present',
      payload: Object.fromEntries([
        [composed, 1],
        [decomposed, 2],
      ]),
    },
  };

  ctx.importBatch([record]);

  const rerun = ctx.importBatch([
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
])('it refuses %s, so native events keep room above the import', (_name, seqs) => {
  const ctx = setupTest();

  const records: ImportRecord[] = seqs.map((seq, index) => ({
    eventID: `old-${index}`,
    atMs: 1,
    actorID: 'old-actor',
    kind: 'history.note',
    subject: { type: 'thread', id: 'main' },
    content: { kind: 'present', payload: {} },
    ...seq,
  }));

  expect(ctx.importBatch(records)).toMatchObject({ kind: 'refused', reason: 'invalid' });
  expect(ctx.store.transaction((sql) => ctx.log.read(sql, {}))).toStrictEqual([]);
});

test('it refuses a record that reuses an attachment ID another record holds', () => {
  const ctx = setupTest();

  const records = ['old-1', 'old-2'].map((eventID): ImportRecord => ({
    eventID,
    atMs: 1,
    actorID: 'old-actor',
    kind: 'history.note',
    subject: { type: 'thread', id: 'main' },
    content: {
      kind: 'present',
      payload: {},
      attachments: [{ attachmentID: 'shared', bytes: new Uint8Array([1]) }],
    },
  }));

  expect(ctx.importBatch(records)).toStrictEqual({
    kind: 'refused',
    reason: 'conflict',
    eventID: 'old-2',
    detail: 'attachment shared already belongs to another event in the log',
  });
});

test('it refuses a record whose payload refers to itself', () => {
  const ctx = setupTest();
  const payload: Record<string, unknown> = {};

  const record: ImportRecord = {
    eventID: 'old-1',
    atMs: 1,
    actorID: 'old-actor',
    kind: 'history.note',
    subject: { type: 'thread', id: 'main' },
    content: { kind: 'present', payload: {} },
  };

  payload['self'] = payload;

  // A source system's records reach the importer untyped, so a payload can hold a cycle.
  const result = ctx.importBatch([
    Object.assign(record, { content: { kind: 'present', payload } }),
  ]);

  expect(result).toMatchObject({ kind: 'refused', reason: 'invalid', eventID: 'old-1' });
});

test('it skips an identical retry of a record whose subject carries an extra property', () => {
  const ctx = setupTest();
  const subject: unknown = { type: 'thread', id: 'main', label: 'extra' };

  const record: ImportRecord = {
    eventID: 'old-1',
    atMs: 1,
    actorID: 'old-actor',
    kind: 'history.note',
    subject: { type: 'thread', id: 'main' },
    content: { kind: 'present', payload: {} },
  };

  // A source system's records reach the importer untyped, so a subject can carry more fields.
  const untyped = Object.assign(record, { subject });

  ctx.importBatch([untyped]);

  expect(ctx.importBatch([untyped])).toStrictEqual({ kind: 'imported', imported: 0, skipped: 1 });
});

test('it rebuilds a projection at the next sync when it was absent while its kind was imported', () => {
  const ctx = setupTest();
  const withoutNotes = openEventLog({ keyRing: openLocalKeyRing(ctx.rootKey), projections: [] });

  ctx.store.transaction((sql) => ctx.log.syncProjections(sql));

  ctx.store.transaction((sql) =>
    importEvents(sql, withoutNotes, [
      {
        eventID: 'old-1',
        atMs: 1,
        actorID: 'old-actor',
        kind: 'notes.written',
        subject: { type: 'note', id: 'n-1' },
        content: { kind: 'present', payload: { text: 'imported while absent' } },
      },
    ]),
  );

  const sync = ctx.store.transaction((sql) => ctx.log.syncProjections(sql));

  expect({ sync, notes: ctx.store.transaction((sql) => ctx.notes.readNotes(sql)) }).toStrictEqual({
    sync: { kind: 'synced', rebuilt: [{ owner: 'notes', name: 'items', throughSeq: 1 }] },
    notes: [{ event_id: 'old-1', seq: 1, text: 'imported while absent', label: null }],
  });
});
