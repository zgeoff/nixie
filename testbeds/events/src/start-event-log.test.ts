import { expect, test } from 'bun:test';
import { openEventLog, openLocalKeyRing } from '@heynixie/events';
import type { AppendDraft } from '@heynixie/events';
import { seedDamagedPayload, seedStaleProjections } from '@heynixie/events/test-utils';
import { NOTES_SCHEMA, buildNotesProjection } from './build-notes-projection.ts';
import { readBlobCell, readCell } from './read-cell.ts';
import { readStoreBytes } from './read-store-bytes.ts';
import { startEventLog } from './start-event-log.ts';

function setupTest() {
  const rootKey = crypto.getRandomValues(new Uint8Array(32));
  const notes = buildNotesProjection('1');

  const started = startEventLog({
    rootKey,
    projections: [notes],
    schemas: [NOTES_SCHEMA],
    bound: true,
  });

  const otherKey = crypto.getRandomValues(new Uint8Array(32));

  return {
    ...started,
    rootKey,
    notes,
    otherLog: openEventLog({ keyRing: openLocalKeyRing(otherKey), projections: [] }),
  };
}

test('it appends events in increasing seq order and reads back each envelope', () => {
  const ctx = setupTest();

  const envelopes = ctx.store.transaction((sql) => [
    ctx.log.append(sql, {
      eventID: 'e-1',
      atMs: 1000,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'note', id: 'n-1' },
      references: [{ role: 'cause', target: { type: 'reminder', id: 'r-9' } }],
      open: { label: 'groceries' },
      payload: { text: 'buy synthetic oats' },
    }),
    ctx.log.append(sql, {
      eventID: 'e-2',
      atMs: 1001,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'note', id: 'n-2' },
      payload: { text: 'second' },
    }),
  ]);

  expect(envelopes).toStrictEqual([
    {
      eventID: 'e-1',
      seq: 1,
      atMs: 1000,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'note', id: 'n-1' },
      references: [{ role: 'cause', target: { type: 'reminder', id: 'r-9' } }],
      open: { label: 'groceries' },
      origin: 'native',
      payload: { kind: 'present' },
      attachments: [],
    },
    {
      eventID: 'e-2',
      seq: 2,
      atMs: 1001,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'note', id: 'n-2' },
      references: [],
      open: null,
      origin: 'native',
      payload: { kind: 'present' },
      attachments: [],
    },
  ]);
});

test('it applies an appended event to the projection that lists its kind in the same transaction', () => {
  const ctx = setupTest();

  ctx.store.transaction((sql) =>
    ctx.log.append(sql, {
      eventID: 'e-1',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'note', id: 'n-1' },
      payload: { text: 'hello' },
    }),
  );

  expect(ctx.store.transaction((sql) => ctx.notes.readNotes(sql))).toStrictEqual([
    { event_id: 'e-1', seq: 1, text: 'hello', label: null },
  ]);
});

test('it decrypts the payload and attachments it sealed', () => {
  const ctx = setupTest();

  ctx.store.transaction((sql) =>
    ctx.log.append(sql, {
      eventID: 'e-1',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'note', id: 'n-1' },
      payload: { text: 'sealed words', nested: { list: [1, true, null] } },
      attachments: [{ attachmentID: 'a-1', bytes: new Uint8Array([0, 1, 2, 250]) }],
    }),
  );

  const read = ctx.store.transaction((sql) => ({
    payload: ctx.log.readPayload(sql, 'e-1'),
    attachment: ctx.log.readAttachment(sql, 'a-1'),
    envelope: ctx.log.readEvent(sql, 'e-1')?.attachments,
  }));

  expect(read).toStrictEqual({
    payload: {
      kind: 'present',
      payload: { text: 'sealed words', nested: { list: [1, true, null] } },
    },
    attachment: { kind: 'present', bytes: new Uint8Array([0, 1, 2, 250]) },
    envelope: [{ attachmentID: 'a-1', sizeBytes: 4 }],
  });
});

test('it stores no plaintext payload or attachment in the database file', () => {
  const ctx = setupTest();

  ctx.store.transaction((sql) =>
    ctx.log.append(sql, {
      eventID: 'e-1',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'note', id: 'n-1' },
      payload: { secret: 'plaintext-marker-payload' },
      attachments: [
        { attachmentID: 'a-1', bytes: new TextEncoder().encode('plaintext-marker-attachment') },
      ],
    }),
  );

  ctx.store.close();

  const bytes = readStoreBytes(ctx.path);

  expect([
    bytes.includes('plaintext-marker-payload'),
    bytes.includes('plaintext-marker-attachment'),
  ]).toStrictEqual([false, false]);
});

test('it leaves no event, key, reference or attachment when the transaction rolls back', () => {
  const ctx = setupTest();

  const attempt = () =>
    ctx.store.transaction((sql) => {
      ctx.log.append(sql, {
        eventID: 'e-1',
        atMs: 1,
        actorID: 'actor-a',
        kind: 'notes.written',
        subject: { type: 'note', id: 'n-1' },
        references: [{ role: 'cause', target: { type: 'x', id: 'y' } }],
        payload: { text: 'never kept' },
        attachments: [{ attachmentID: 'a-1', bytes: new Uint8Array([1]) }],
      });

      throw new Error('the feature failed after appending');
    });

  expect(attempt).toThrow('the feature failed after appending');

  expect(
    ctx.store.transaction((sql) =>
      ['events_log', 'events_keys', 'events_references', 'events_attachments', 'notes_items'].map(
        (table) => readCell(sql, `SELECT COUNT(*) FROM ${table}`),
      ),
    ),
  ).toStrictEqual([0, 0, 0, 0, 0]);
});

test.each([
  ['a kind no projection lists', { kind: 'notes.unlisted' }, /no projection lists that kind/u],
  ['a kind the log reserves', { kind: 'events.erased' }, /the log owns its kinds/u],
  ['a malformed kind', { kind: 'Notes' }, /set kind/u],
  ['an empty subject id', { subject: { type: 'note', id: '' } }, /set subject/u],
  [
    'a repeated attachment ID',
    {
      attachments: [
        { attachmentID: 'a', bytes: new Uint8Array() },
        { attachmentID: 'a', bytes: new Uint8Array() },
      ],
    },
    /appears twice/u,
  ],
])('it refuses to append %s', (_name, change, message) => {
  const ctx = setupTest();

  const draft = {
    eventID: 'e-1',
    atMs: 1,
    actorID: 'actor-a',
    kind: 'notes.written',
    subject: { type: 'note', id: 'n-1' },
    payload: { text: 'x' },
    ...change,
  };

  expect(() => ctx.store.transaction((sql) => ctx.log.append(sql, draft))).toThrow(message);
});

test('it refuses a duplicate event ID', () => {
  const ctx = setupTest();

  const draft = {
    eventID: 'e-1',
    atMs: 1,
    actorID: 'actor-a',
    kind: 'notes.written',
    subject: { type: 'note', id: 'n-1' },
    payload: {},
  };

  ctx.store.transaction((sql) => ctx.log.append(sql, draft));

  expect(() => ctx.store.transaction((sql) => ctx.log.append(sql, draft))).toThrow();
});

test('it fails to open a payload under a different root key', () => {
  const ctx = setupTest();

  ctx.store.transaction((sql) =>
    ctx.log.append(sql, {
      eventID: 'e-1',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'note', id: 'n-1' },
      payload: { text: 'x' },
    }),
  );

  expect(() => ctx.store.transaction((sql) => ctx.otherLog.readPayload(sql, 'e-1'))).toThrow();
});

test('it reports the key ring check as unbound, then matched for the bound key and mismatched for another', () => {
  const ctx = setupTest();

  const unbound = startEventLog({
    rootKey: ctx.rootKey,
    projections: [],
    schemas: [],
    bound: false,
  });

  const before = unbound.store.transaction((sql) => unbound.log.checkKeyRing(sql));

  const checks = unbound.store.transaction((sql) => ({
    before,
    bind: unbound.log.bindKeyRing(sql),
    again: unbound.log.bindKeyRing(sql),
    same: unbound.log.checkKeyRing(sql),
    other: ctx.otherLog.checkKeyRing(sql),
  }));

  expect(checks).toStrictEqual({
    before: { kind: 'unbound' },
    bind: { kind: 'bound' },
    again: { kind: 'already-bound' },
    same: { kind: 'matched' },
    other: { kind: 'mismatched' },
  });
});

test('it refuses to append to a log whose key ring is not bound yet', () => {
  const ctx = setupTest();

  const unbound = startEventLog({
    rootKey: ctx.rootKey,
    projections: [ctx.notes],
    schemas: [NOTES_SCHEMA],
    bound: false,
  });

  expect(() =>
    unbound.store.transaction((sql) =>
      unbound.log.append(sql, {
        eventID: 'e-1',
        atMs: 1,
        actorID: 'actor-a',
        kind: 'notes.written',
        subject: { type: 'note', id: 'n-1' },
        payload: { text: 'x' },
      }),
    ),
  ).toThrow('bind the key ring before the first write');
});

test('it refuses to append or erase under a key ring the log was not bound to', () => {
  const ctx = setupTest();
  const otherKey = crypto.getRandomValues(new Uint8Array(32));
  const other = openEventLog({ keyRing: openLocalKeyRing(otherKey), projections: [ctx.notes] });

  ctx.store.transaction((sql) =>
    ctx.log.append(sql, {
      eventID: 'e-1',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'note', id: 'n-1' },
      payload: { text: 'x' },
    }),
  );

  expect(() =>
    ctx.store.transaction((sql) =>
      other.append(sql, {
        eventID: 'e-2',
        atMs: 2,
        actorID: 'actor-a',
        kind: 'notes.written',
        subject: { type: 'note', id: 'n-2' },
        payload: { text: 'y' },
      }),
    ),
  ).toThrow('the key ring is not the one this log was bound to');

  expect(() =>
    ctx.store.transaction((sql) =>
      other.erase(sql, { eventID: 'e-1' }, { actorID: 'actor-a', atMs: 3 }),
    ),
  ).toThrow('the key ring is not the one this log was bound to');

  expect(
    ctx.store.transaction((sql) => ctx.log.read(sql, {}).map((event) => event.eventID)),
  ).toStrictEqual(['e-1']);
});

test('it fails to open a damaged payload and never reads it as erased', () => {
  const ctx = setupTest();

  ctx.store.transaction((sql) =>
    ctx.log.append(sql, {
      eventID: 'e-1',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'note', id: 'n-1' },
      payload: { text: 'x' },
    }),
  );

  seedDamagedPayload(ctx.store, 'e-1');

  expect(() => ctx.store.transaction((sql) => ctx.log.readPayload(sql, 'e-1'))).toThrow();

  expect(ctx.store.transaction((sql) => ctx.log.readEvent(sql, 'e-1')?.payload)).toStrictEqual({
    kind: 'present',
  });
});

test('it names the event and the cause when a rebuild cannot open a payload', () => {
  const ctx = setupTest();

  ctx.store.transaction((sql) => {
    ctx.log.syncProjections(sql);

    ctx.log.append(sql, {
      eventID: 'e-1',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'note', id: 'n-1' },
      payload: { text: 'x' },
    });
  });

  seedDamagedPayload(ctx.store, 'e-1');
  seedStaleProjections(ctx.store);

  expect(ctx.store.transaction((sql) => ctx.log.syncProjections(sql))).toStrictEqual({
    kind: 'failed',
    owner: 'notes',
    name: 'items',
    eventID: 'e-1',
    detail: 'payload could not be opened for event e-1',
  });
});

test('it erases one event, keeping its envelope and open part, and records the erasure', () => {
  const ctx = setupTest();

  ctx.store.transaction((sql) =>
    ctx.log.append(sql, {
      eventID: 'e-1',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'note', id: 'n-1' },
      open: { label: 'kept' },
      payload: { text: 'gone' },
      attachments: [{ attachmentID: 'a-1', bytes: new Uint8Array([7]) }],
    }),
  );

  const result = ctx.store.transaction((sql) =>
    ctx.log.erase(sql, { eventID: 'e-1' }, { actorID: 'owner-1', atMs: 50 }),
  );

  expect(result).toStrictEqual({ erasedEventIDs: ['e-1'] });

  expect(
    ctx.store.transaction((sql) => ({
      events: ctx.log.read(sql, {}),
      payload: ctx.log.readPayload(sql, 'e-1'),
      attachment: ctx.log.readAttachment(sql, 'a-1'),
      keys: readCell(sql, 'SELECT COUNT(*) FROM events_keys'),
      notes: ctx.notes.readNotes(sql),
    })),
  ).toStrictEqual({
    events: [
      {
        eventID: 'e-1',
        seq: 1,
        atMs: 1,
        actorID: 'actor-a',
        kind: 'notes.written',
        subject: { type: 'note', id: 'n-1' },
        references: [],
        open: { label: 'kept' },
        origin: 'native',
        payload: { kind: 'erased', erasedAtMs: 50 },
        attachments: [],
      },
      {
        eventID: expect.any(String),
        seq: 2,
        atMs: 50,
        actorID: 'owner-1',
        kind: 'events.erased',
        subject: { type: 'note', id: 'n-1' },
        references: [{ role: 'erases', target: { type: 'event', id: 'e-1' } }],
        open: { count: 1 },
        origin: 'native',
        payload: { kind: 'present' },
        attachments: [],
      },
    ],
    payload: { kind: 'erased', erasedAtMs: 50 },
    attachment: { kind: 'missing' },
    keys: 1,
    notes: [{ event_id: 'e-1', seq: 1, text: null, label: 'kept' }],
  });
});

test('it erases a subject with every event that copies from it, and nothing else', () => {
  const ctx = setupTest();

  ctx.store.transaction((sql) => {
    const write = (
      eventID: string,
      subjectID: string,
      references: { role: string; target: { type: string; id: string } }[],
    ) =>
      ctx.log.append(sql, {
        eventID,
        atMs: 1,
        actorID: 'actor-a',
        kind: 'notes.written',
        subject: { type: 'note', id: subjectID },
        references,
        payload: { text: eventID },
      });

    write('e-own', 'n-1', []);
    write('e-copy', 'n-2', [{ role: 'copies', target: { type: 'note', id: 'n-1' } }]);
    write('e-cause', 'n-3', [{ role: 'cause', target: { type: 'note', id: 'n-1' } }]);
    write('e-other', 'n-4', []);
  });

  const result = ctx.store.transaction((sql) =>
    ctx.log.erase(sql, { subject: { type: 'note', id: 'n-1' } }, { actorID: 'owner-1', atMs: 9 }),
  );

  expect(result).toStrictEqual({ erasedEventIDs: ['e-own', 'e-copy'] });

  expect(
    ctx.store.transaction((sql) =>
      ['e-own', 'e-copy', 'e-cause', 'e-other'].map((id) => ctx.log.readPayload(sql, id).kind),
    ),
  ).toStrictEqual(['erased', 'erased', 'present', 'present']);
});

test('it erases nothing and records nothing for a target with no live events', () => {
  const ctx = setupTest();

  const result = ctx.store.transaction((sql) =>
    ctx.log.erase(sql, { subject: { type: 'note', id: 'none' } }, { actorID: 'owner-1', atMs: 9 }),
  );

  expect(result).toStrictEqual({ erasedEventIDs: [] });
  expect(ctx.store.transaction((sql) => ctx.log.read(sql, {}))).toStrictEqual([]);
});

test('it leaves no erased key, ciphertext or plaintext in the database or its WAL after scrub and reopen', () => {
  const ctx = setupTest();

  ctx.store.transaction((sql) =>
    ctx.log.append(sql, {
      eventID: 'e-1',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'note', id: 'n-1' },
      payload: { text: 'erase-marker-payload' },
      attachments: [
        { attachmentID: 'a-1', bytes: new TextEncoder().encode('erase-marker-attachment') },
      ],
    }),
  );

  const sealed = ctx.store.transaction((sql) => ({
    wrapped: readBlobCell(sql, 'SELECT wrapped FROM events_keys'),
    payload: readBlobCell(sql, 'SELECT payload FROM events_log'),
    attachment: readBlobCell(sql, 'SELECT content FROM events_attachments'),
  }));

  ctx.store.transaction((sql) =>
    ctx.log.erase(sql, { eventID: 'e-1' }, { actorID: 'owner-1', atMs: 2 }),
  );

  ctx.store.scrub();
  ctx.store.close();

  const reopened = ctx.reopen();
  const payload = reopened.transaction((sql) => ctx.log.readPayload(sql, 'e-1'));

  reopened.close();

  const bytes = readStoreBytes(ctx.path);

  expect({
    payload,
    wrappedKey: bytes.includes(Buffer.from(sealed.wrapped)),
    sealedPayload: bytes.includes(Buffer.from(sealed.payload)),
    sealedAttachment: bytes.includes(Buffer.from(sealed.attachment)),
    plaintext: bytes.includes('erase-marker'),
  }).toStrictEqual({
    payload: { kind: 'erased', erasedAtMs: 2 },
    wrappedKey: false,
    sealedPayload: false,
    sealedAttachment: false,
    plaintext: false,
  });
});

test('it keeps the sealed bytes on disk until erasure, so the scrub check can fail', () => {
  const ctx = setupTest();

  ctx.store.transaction((sql) =>
    ctx.log.append(sql, {
      eventID: 'e-1',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'note', id: 'n-1' },
      payload: { text: 'x' },
    }),
  );

  const wrapped = ctx.store.transaction((sql) =>
    readBlobCell(sql, 'SELECT wrapped FROM events_keys'),
  );

  ctx.store.close();

  expect(readStoreBytes(ctx.path).includes(Buffer.from(wrapped))).toBe(true);
});

test('it reads, erases and reports events of a kind whose feature is not installed', () => {
  const ctx = setupTest();

  const withFeature = openEventLog({
    keyRing: openLocalKeyRing(ctx.rootKey),
    projections: [
      {
        ...buildNotesProjection('1'),
        name: 'gone',
        kinds: ['gone.thing'],
        apply: () => {},
        forget: () => {},
      },
    ],
  });

  ctx.store.transaction((sql) =>
    withFeature.append(sql, {
      eventID: 'e-gone',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'gone.thing',
      subject: { type: 'gone', id: 'g-1' },
      open: { tool: 'synthetic.tool' },
      payload: { text: 'from a removed feature' },
    }),
  );

  const read = ctx.store.transaction((sql) => ({
    envelope: ctx.log.readEvent(sql, 'e-gone'),
    payload: ctx.log.readPayload(sql, 'e-gone'),
    erased: ctx.log.erase(sql, { eventID: 'e-gone' }, { actorID: 'owner-1', atMs: 5 }),
    after: ctx.log.readEvent(sql, 'e-gone')?.payload,
  }));

  expect(read).toStrictEqual({
    envelope: {
      eventID: 'e-gone',
      seq: 1,
      atMs: 1,
      actorID: 'actor-a',
      kind: 'gone.thing',
      subject: { type: 'gone', id: 'g-1' },
      references: [],
      open: { tool: 'synthetic.tool' },
      origin: 'native',
      payload: { kind: 'present' },
      attachments: [],
    },
    payload: { kind: 'present', payload: { text: 'from a removed feature' } },
    erased: { erasedEventIDs: ['e-gone'] },
    after: { kind: 'erased', erasedAtMs: 5 },
  });
});

test('it reads a page after a seq, limited, and filtered by subject', () => {
  const ctx = setupTest();

  ctx.store.transaction((sql) => {
    for (const [eventID, noteID] of [
      ['e-1', 'n-a'],
      ['e-2', 'n-b'],
      ['e-3', 'n-a'],
      ['e-4', 'n-a'],
    ] as const) {
      ctx.log.append(sql, {
        eventID,
        atMs: 1,
        actorID: 'actor-a',
        kind: 'notes.written',
        subject: { type: 'note', id: noteID },
        payload: {},
      });
    }
  });

  const pages = ctx.store.transaction((sql) => ({
    afterFirst: ctx.log.read(sql, { afterSeq: 1, limit: 2 }).map((event) => event.eventID),
    subject: ctx.log
      .read(sql, { subject: { type: 'note', id: 'n-a' }, afterSeq: 1 })
      .map((event) => event.eventID),
  }));

  expect(pages).toStrictEqual({ afterFirst: ['e-2', 'e-3'], subject: ['e-3', 'e-4'] });
});

test('it keeps committed events and their payloads across a close and reopen', () => {
  const ctx = setupTest();

  ctx.store.transaction((sql) =>
    ctx.log.append(sql, {
      eventID: 'e-1',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'note', id: 'n-1' },
      payload: { text: 'durable' },
    }),
  );

  ctx.store.close();

  const reopened = ctx.reopen();
  const log = openEventLog({ keyRing: openLocalKeyRing(ctx.rootKey), projections: [ctx.notes] });

  const appended = reopened.transaction((sql) =>
    log.append(sql, {
      eventID: 'e-2',
      atMs: 2,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'note', id: 'n-2' },
      payload: {},
    }),
  );

  expect({
    seq: appended.seq,
    payload: reopened.transaction((sql) => log.readPayload(sql, 'e-1')),
  }).toStrictEqual({
    seq: 2,
    payload: { kind: 'present', payload: { text: 'durable' } },
  });
});

test('it rebuilds a projection whose version changed to the rows the live path left, erasures included', () => {
  const ctx = setupTest();

  ctx.store.transaction((sql) => ctx.log.syncProjections(sql));

  ctx.store.transaction((sql) => {
    for (const eventID of ['e-1', 'e-2', 'e-3']) {
      ctx.log.append(sql, {
        eventID,
        atMs: 1,
        actorID: 'actor-a',
        kind: 'notes.written',
        subject: { type: 'note', id: eventID },
        open: { label: `label-${eventID}` },
        payload: { text: `text-${eventID}` },
      });
    }

    ctx.log.erase(sql, { eventID: 'e-2' }, { actorID: 'owner-1', atMs: 2 });
  });

  const live = ctx.store.transaction((sql) => ctx.notes.readNotes(sql));
  const nextNotes = buildNotesProjection('2');

  const nextLog = openEventLog({
    keyRing: openLocalKeyRing(ctx.rootKey),
    projections: [nextNotes],
  });

  const sync = ctx.store.transaction((sql) => nextLog.syncProjections(sql));

  expect(sync).toStrictEqual({
    kind: 'synced',
    rebuilt: [{ owner: 'notes', name: 'items', throughSeq: 3 }],
  });

  expect(ctx.store.transaction((sql) => nextNotes.readNotes(sql))).toStrictEqual(live);
});

test('it skips a projection whose recorded version matches', () => {
  const ctx = setupTest();

  ctx.store.transaction((sql) => ctx.log.syncProjections(sql));

  expect(ctx.store.transaction((sql) => ctx.log.syncProjections(sql))).toStrictEqual({
    kind: 'synced',
    rebuilt: [],
  });
});

test('it reports a failed rebuild and leaves that projection as it was', () => {
  const ctx = setupTest();

  ctx.store.transaction((sql) => {
    ctx.log.syncProjections(sql);

    ctx.log.append(sql, {
      eventID: 'e-1',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'note', id: 'n-1' },
      payload: { text: 'kept' },
    });
  });

  const failing = {
    ...buildNotesProjection('2'),
    apply: () => {
      throw new Error('synthetic apply failure');
    },
  };

  const nextLog = openEventLog({ keyRing: openLocalKeyRing(ctx.rootKey), projections: [failing] });
  const sync = ctx.store.transaction((sql) => nextLog.syncProjections(sql));

  expect(sync).toStrictEqual({
    kind: 'failed',
    owner: 'notes',
    name: 'items',
    eventID: 'e-1',
    detail: 'synthetic apply failure',
  });

  expect(ctx.store.transaction((sql) => ctx.notes.readNotes(sql))).toStrictEqual([
    { event_id: 'e-1', seq: 1, text: 'kept', label: null },
  ]);
});

test('it refuses two projections with the same owner and name', () => {
  const ctx = setupTest();

  const log = openEventLog({
    keyRing: openLocalKeyRing(ctx.rootKey),
    projections: [buildNotesProjection('1'), buildNotesProjection('1')],
  });

  expect(ctx.store.transaction((sql) => log.syncProjections(sql))).toStrictEqual({
    kind: 'duplicate-projection',
    owner: 'notes',
    name: 'items',
  });
});

test('it rebuilds every projection at the next sync once the ledger is seeded stale', () => {
  const ctx = setupTest();

  ctx.store.transaction((sql) => {
    ctx.log.syncProjections(sql);

    ctx.log.append(sql, {
      eventID: 'e-1',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'note', id: 'n-1' },
      payload: { text: 'rebuilt' },
    });
  });

  seedStaleProjections(ctx.store);

  const sync = ctx.store.transaction((sql) => ctx.log.syncProjections(sql));

  expect(sync).toStrictEqual({
    kind: 'synced',
    rebuilt: [{ owner: 'notes', name: 'items', throughSeq: 1 }],
  });

  expect(ctx.store.transaction((sql) => ctx.notes.readNotes(sql))).toStrictEqual([
    { event_id: 'e-1', seq: 1, text: 'rebuilt', label: null },
  ]);
});

test('it forgets an erasure at the next sync when the projection was not installed during it', () => {
  const ctx = setupTest();
  const withoutNotes = openEventLog({ keyRing: openLocalKeyRing(ctx.rootKey), projections: [] });

  ctx.store.transaction((sql) => {
    ctx.log.syncProjections(sql);

    ctx.log.append(sql, {
      eventID: 'e-1',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'note', id: 'n-1' },
      open: { label: 'kept' },
      payload: { text: 'forget me' },
    });
  });

  ctx.store.transaction((sql) =>
    withoutNotes.erase(sql, { eventID: 'e-1' }, { actorID: 'actor-a', atMs: 2 }),
  );

  const sync = ctx.store.transaction((sql) => ctx.log.syncProjections(sql));

  expect(sync).toStrictEqual({ kind: 'synced', rebuilt: [] });

  expect(ctx.store.transaction((sql) => ctx.notes.readNotes(sql))).toStrictEqual([
    { event_id: 'e-1', seq: 1, text: null, label: 'kept' },
  ]);
});

test('it leaves nothing behind from an append that failed inside a transaction the caller commits', () => {
  const ctx = setupTest();

  const draft = {
    eventID: 'e-1',
    atMs: 1,
    actorID: 'actor-a',
    kind: 'notes.written',
    subject: { type: 'note', id: 'n-1' },
    payload: { text: 'x' },
  };

  ctx.store.transaction((sql) => ctx.log.append(sql, draft));

  const keys = ctx.store.transaction((sql) => {
    expect(() => ctx.log.append(sql, draft)).toThrow();

    return readCell(sql, 'SELECT COUNT(*) FROM events_keys');
  });

  expect(keys).toBe(1);
});

test.each([
  ['a negative limit', { limit: -1 }, 'set limit to a whole number of 1 or more'],
  ['a zero limit', { limit: 0 }, 'set limit to a whole number of 1 or more'],
  ['a fractional afterSeq', { afterSeq: 1.5 }, 'set afterSeq to a whole number of 0 or more'],
])('it refuses to read with %s', (_name, query, message) => {
  const ctx = setupTest();

  expect(() => ctx.store.transaction((sql) => ctx.log.read(sql, query))).toThrow(message);
});

test('it refuses to append a draft whose reference is not an object', () => {
  const ctx = setupTest();
  const references: unknown = [null];

  const draft: AppendDraft = {
    eventID: 'e-1',
    atMs: 1,
    actorID: 'actor-a',
    kind: 'notes.written',
    subject: { type: 'note', id: 'n-1' },
    payload: {},
    references: [],
  };

  // An untyped caller can send any value, so the log checks each reference's shape.
  const untyped = Object.assign(draft, { references });

  expect(() => ctx.store.transaction((sql) => ctx.log.append(sql, untyped))).toThrow(
    'give each reference a non-empty role and a target',
  );
});

test('it refuses to sync projections under a key ring the log was not bound to', () => {
  const ctx = setupTest();
  const otherKey = crypto.getRandomValues(new Uint8Array(32));
  const other = openEventLog({ keyRing: openLocalKeyRing(otherKey), projections: [ctx.notes] });

  expect(() => ctx.store.transaction((sql) => other.syncProjections(sql))).toThrow(
    'the key ring is not the one this log was bound to',
  );
});

test.each(['references', 'attachments'])(
  'it refuses to append a draft whose %s array has a hole',
  (field) => {
    const ctx = setupTest();
    const holey: unknown[] = [];

    const draft: AppendDraft = {
      eventID: 'e-1',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'note', id: 'n-1' },
      payload: {},
    };

    holey.length = 1;

    // An untyped caller can send a sparse array, whose hole a plain every() would skip.
    const untyped = Object.assign(draft, { [field]: holey });

    expect(() => ctx.store.transaction((sql) => ctx.log.append(sql, untyped))).toThrow(
      /give each/u,
    );
  },
);
