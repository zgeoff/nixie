import { expect, test } from 'bun:test';
import { isDamagedRecord, openEventLog, openLocalKeyRing } from '@heynixie/events';
import type { AppendDraft, EventEnvelope, ProjectedEvent } from '@heynixie/events';
import { importEvents } from '@heynixie/events/import';
import {
  seedDamagedPayload,
  seedErasedFlag,
  seedLostAttachment,
  seedLostKeyCheck,
  seedStaleProjections,
  seedTextKey,
  seedTextPayload,
} from '@heynixie/events/test-utils';
import type { Sql } from '@heynixie/storage';
import { KEYED_SCHEMA, buildKeyedProjection } from './build-keyed-projection.ts';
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
    schemas: [NOTES_SCHEMA, KEYED_SCHEMA],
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
        open: { count: 1, target: 'event' },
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

  expect(
    ctx.store
      .transaction((sql) => ctx.log.read(sql, {}))
      .filter((event) => event.kind === 'events.erased')
      .map((event) => [event.subject, event.open]),
  ).toStrictEqual([
    [
      { type: 'note', id: 'n-1' },
      { count: 2, target: 'subject' },
    ],
  ]);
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

test('it refuses an erasure that a projection left out after use would miss, and erases once it is back', () => {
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
      references: [{ role: 'copies', target: { type: 'task', id: 't-1' } }],
      open: { label: 'kept' },
      payload: { text: 'copied from the task' },
    });
  });

  expect(() =>
    ctx.store.transaction((sql) =>
      withoutNotes.erase(
        sql,
        { subject: { type: 'task', id: 't-1' } },
        { actorID: 'actor-a', atMs: 2 },
      ),
    ),
  ).toThrow(
    'cannot erase: projection notes/items read notes.written events and is not installed, so a copy may stay in its rows; install it, sync, and erase again',
  );

  const refusedState = ctx.store.transaction((sql) => ({
    payload: ctx.log.readPayload(sql, 'e-1').kind,
    notes: ctx.notes.readNotes(sql),
  }));

  const erased = ctx.store.transaction((sql) => {
    ctx.log.syncProjections(sql);

    return ctx.log.erase(
      sql,
      { subject: { type: 'task', id: 't-1' } },
      { actorID: 'actor-a', atMs: 3 },
    );
  });

  expect({
    refusedState,
    erased,
    notes: ctx.store.transaction((sql) => ctx.notes.readNotes(sql)),
  }).toStrictEqual({
    refusedState: {
      payload: 'present',
      notes: [{ event_id: 'e-1', seq: 1, text: 'copied from the task', label: null }],
    },
    erased: { erasedEventIDs: ['e-1'] },
    notes: [{ event_id: 'e-1', seq: 1, text: null, label: 'kept' }],
  });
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

test('it calls forget once for a live erasure, and not again at the next sync', () => {
  const ctx = setupTest();
  const forgotten: string[] = [];

  const counting = {
    ...ctx.notes,
    forget: (sql: Sql, event: EventEnvelope) => {
      forgotten.push(event.eventID);
      ctx.notes.forget(sql, event);
    },
  };

  const log = openEventLog({ keyRing: openLocalKeyRing(ctx.rootKey), projections: [counting] });

  ctx.store.transaction((sql) => {
    log.syncProjections(sql);

    log.append(sql, {
      eventID: 'e-1',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'note', id: 'n-1' },
      payload: { text: 'x' },
    });

    log.erase(sql, { eventID: 'e-1' }, { actorID: 'actor-a', atMs: 2 });
  });

  ctx.store.transaction((sql) => log.syncProjections(sql));

  expect(forgotten).toStrictEqual(['e-1']);
});

test('it names the event when a rebuild meets a payload stored as text', () => {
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

  seedTextPayload(ctx.store, 'e-1');
  seedStaleProjections(ctx.store);

  expect(ctx.store.transaction((sql) => ctx.log.syncProjections(sql))).toStrictEqual({
    kind: 'failed',
    owner: 'notes',
    name: 'items',
    eventID: 'e-1',
    detail: 'payload could not be opened for event e-1',
  });
});

test('it gives a projection the same payload values live as in a rebuild', () => {
  const ctx = setupTest();
  const seen: boolean[] = [];

  const watching = {
    ...ctx.notes,
    apply: (sql: Sql, event: ProjectedEvent) => {
      seen.push(Object.is(event.data['value'], -0));
      ctx.notes.apply(sql, event);
    },
  };

  const log = openEventLog({ keyRing: openLocalKeyRing(ctx.rootKey), projections: [watching] });

  ctx.store.transaction((sql) => {
    log.syncProjections(sql);

    log.append(sql, {
      eventID: 'e-1',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'note', id: 'n-1' },
      payload: { text: 'x', value: -0 },
    });
  });

  seedStaleProjections(ctx.store);

  ctx.store.transaction((sql) => log.syncProjections(sql));

  expect(seen).toStrictEqual([false, false]);
});

test('it rebuilds a projection that replaces rows by key to the rows live work left', () => {
  const ctx = setupTest();
  const keyed = buildKeyedProjection('1');
  const log = openEventLog({ keyRing: openLocalKeyRing(ctx.rootKey), projections: [keyed] });

  // k-1 loses its last set, as a replaced timer does. k-2 loses an earlier set after a later one.
  const drafts = [
    ['e-1', 'k-1'],
    ['e-2', 'k-1'],
    ['e-3', 'k-2'],
    ['e-4', 'k-2'],
  ].map(([eventID = '', key = ''], index) => ({
    eventID,
    atMs: index + 1,
    actorID: 'actor-a',
    kind: 'keyed.set',
    subject: { type: 'key', id: key },
    payload: { value: eventID },
  }));

  const live = ctx.store.transaction((sql) => {
    log.syncProjections(sql);

    for (const draft of drafts) {
      log.append(sql, draft);
    }

    for (const eventID of ['e-2', 'e-3']) {
      log.erase(sql, { eventID }, { actorID: 'actor-a', atMs: 9 });
    }

    return keyed.readKeyed(sql);
  });

  const nextLog = openEventLog({
    keyRing: openLocalKeyRing(ctx.rootKey),
    projections: [{ ...keyed, version: '2' }],
  });

  const rebuilt = ctx.store.transaction((sql) => {
    nextLog.syncProjections(sql);

    return keyed.readKeyed(sql);
  });

  expect({ live, rebuilt }).toStrictEqual({
    live: [{ key: 'k-2', set_seq: 4, value: 'e-4' }],
    rebuilt: [{ key: 'k-2', set_seq: 4, value: 'e-4' }],
  });
});

test('it still refuses the erasure after an import while the projection was left out', () => {
  const ctx = setupTest();
  const withoutNotes = openEventLog({ keyRing: openLocalKeyRing(ctx.rootKey), projections: [] });

  const records = ['old-1', 'old-2'].map((eventID, index) => ({
    eventID,
    atMs: index + 1,
    actorID: 'old-actor',
    kind: 'notes.written',
    subject: { type: 'note', id: eventID },
    content: { kind: 'present' as const, payload: { text: `imported as ${eventID}` } },
  }));

  const imports = ctx.store.transaction((sql) => {
    ctx.log.syncProjections(sql);

    return [
      importEvents(sql, ctx.log, records.slice(0, 1)),
      importEvents(sql, withoutNotes, records.slice(1)),
    ];
  });

  expect(imports).toStrictEqual([
    { kind: 'imported', imported: 1, skipped: 0 },
    { kind: 'imported', imported: 1, skipped: 0 },
  ]);

  expect(() =>
    ctx.store.transaction((sql) =>
      withoutNotes.erase(sql, { eventID: 'old-1' }, { actorID: 'actor-a', atMs: 3 }),
    ),
  ).toThrow('cannot erase: projection notes/items read notes.written events and is not installed');
});

test('it refuses every read of an event marked erased that still holds an attachment', () => {
  const ctx = setupTest();

  ctx.store.transaction((sql) => {
    ctx.log.syncProjections(sql);

    ctx.log.append(sql, {
      eventID: 'e-1',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'note', id: 'n-1' },
      payload: { text: 'still sealed' },
      attachments: [{ attachmentID: 'a-1', bytes: new Uint8Array([1]) }],
    });
  });

  seedErasedFlag(ctx.store, 'e-1');
  seedStaleProjections(ctx.store);

  const damage =
    'event e-1 is damaged: it is marked erased but still holds its key, payload or attachments';

  expect(() => ctx.store.transaction((sql) => ctx.log.readPayload(sql, 'e-1'))).toThrow(damage);
  expect(() => ctx.store.transaction((sql) => ctx.log.readEvent(sql, 'e-1'))).toThrow(damage);
  expect(() => ctx.store.transaction((sql) => ctx.log.read(sql, {}))).toThrow(damage);

  expect(ctx.store.transaction((sql) => ctx.log.syncProjections(sql))).toStrictEqual({
    kind: 'failed',
    owner: 'notes',
    name: 'items',
    eventID: 'e-1',
    detail: damage,
  });
});

test('it refuses every read of an event whose attachment row was lost, naming the event', () => {
  const ctx = setupTest();

  ctx.store.transaction((sql) => {
    ctx.log.syncProjections(sql);

    ctx.log.append(sql, {
      eventID: 'e-1',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'note', id: 'n-1' },
      payload: { text: 'with two files' },
      attachments: [
        { attachmentID: 'a-1', bytes: new Uint8Array([1]) },
        { attachmentID: 'a-2', bytes: new Uint8Array([2]) },
      ],
    });
  });

  seedLostAttachment(ctx.store, 'a-2');
  seedStaleProjections(ctx.store);

  const damage = 'event e-1 is damaged: it was written with 2 attachments but 1 remain';

  expect(() => ctx.store.transaction((sql) => ctx.log.readPayload(sql, 'e-1'))).toThrow(damage);
  expect(() => ctx.store.transaction((sql) => ctx.log.readEvent(sql, 'e-1'))).toThrow(damage);
  expect(() => ctx.store.transaction((sql) => ctx.log.read(sql, {}))).toThrow(damage);
  expect(() => ctx.store.transaction((sql) => ctx.log.readAttachment(sql, 'a-1'))).toThrow(damage);

  expect(ctx.store.transaction((sql) => ctx.log.syncProjections(sql))).toStrictEqual({
    kind: 'failed',
    owner: 'notes',
    name: 'items',
    eventID: 'e-1',
    detail: damage,
  });
});

test('it refuses to bind a key ring to a log that holds sealed keys but lost its key check', () => {
  const ctx = setupTest();
  const otherKeyRing = openLocalKeyRing(crypto.getRandomValues(new Uint8Array(32)));
  const otherLog = openEventLog({ keyRing: otherKeyRing, projections: [ctx.notes] });

  ctx.store.transaction((sql) => {
    ctx.log.syncProjections(sql);

    ctx.log.append(sql, {
      eventID: 'e-1',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'note', id: 'n-1' },
      payload: { text: 'sealed under the first key' },
    });
  });

  seedLostKeyCheck(ctx.store);

  expect(() => ctx.store.transaction((sql) => otherLog.bindKeyRing(sql))).toThrow(
    'cannot bind: the log holds sealed keys but no key check, so it is damaged',
  );

  expect(ctx.store.transaction((sql) => otherLog.checkKeyRing(sql))).toStrictEqual({
    kind: 'unbound',
  });
});

test.each([
  ['a flipped bit in the sealed payload', 'flipped'],
  ['a payload stored as text', 'text'],
])(
  'it reports %s as a damaged record, so a reader can tell it from a store failure',
  (_name, damage) => {
    const ctx = setupTest();

    ctx.store.transaction((sql) => {
      ctx.log.syncProjections(sql);

      ctx.log.append(sql, {
        eventID: 'e-1',
        atMs: 1,
        actorID: 'actor-a',
        kind: 'notes.written',
        subject: { type: 'note', id: 'n-1' },
        payload: { text: 'sealed' },
      });
    });

    const seeds: Record<string, () => void> = {
      flipped: () => {
        seedDamagedPayload(ctx.store, 'e-1');
      },
      text: () => {
        seedTextPayload(ctx.store, 'e-1');
      },
    };

    seeds[damage]?.();

    expect(() => ctx.store.transaction((sql) => ctx.log.readPayload(sql, 'e-1'))).toThrow(
      expect.objectContaining({ name: 'DamagedRecordError', eventID: 'e-1' }),
    );

    expect(isDamagedRecord(new Error('database is locked'))).toBe(false);
  },
);

test.each([
  ['a payload with a flipped bit', 'flipped', ['a-1', 'a-2']],
  ['a lost attachment row', 'lost-attachment', ['a-1']],
])(
  'it refuses to erase an event with %s, and changes nothing',
  (_name, damage, attachmentsLeft) => {
    const ctx = setupTest();

    ctx.store.transaction((sql) => {
      ctx.log.syncProjections(sql);

      ctx.log.append(sql, {
        eventID: 'e-1',
        atMs: 1,
        actorID: 'actor-a',
        kind: 'notes.written',
        subject: { type: 'note', id: 'n-1' },
        payload: { text: 'damaged before erasure' },
        attachments: [
          { attachmentID: 'a-1', bytes: new Uint8Array([1]) },
          { attachmentID: 'a-2', bytes: new Uint8Array([2]) },
        ],
      });
    });

    const seeds: Record<string, () => void> = {
      flipped: () => {
        seedDamagedPayload(ctx.store, 'e-1');
      },
      'lost-attachment': () => {
        seedLostAttachment(ctx.store, 'a-2');
      },
    };

    seeds[damage]?.();

    const before = ctx.store.transaction((sql) =>
      sql.all('SELECT key_id IS NOT NULL AS keeps_key, erased, attachment_count FROM events_log'),
    );

    expect(() =>
      ctx.store.transaction((sql) =>
        ctx.log.erase(sql, { eventID: 'e-1' }, { actorID: 'actor-a', atMs: 2 }),
      ),
    ).toThrow(expect.objectContaining({ name: 'DamagedRecordError', eventID: 'e-1' }));

    expect(
      ctx.store.transaction((sql) => ({
        log: sql.all(
          'SELECT key_id IS NOT NULL AS keeps_key, erased, attachment_count FROM events_log',
        ),
        attachments: sql.all('SELECT attachment_id FROM events_attachments ORDER BY attachment_id'),
        keys: sql.all('SELECT key_id FROM events_keys').length,
      })),
    ).toStrictEqual({
      log: before,
      attachments: attachmentsLeft.map((attachmentID) => ({ attachment_id: attachmentID })),
      keys: 1,
    });
  },
);

test('it reports a wrapped key stored as text as damage to its event', () => {
  const ctx = setupTest();

  ctx.store.transaction((sql) => {
    ctx.log.syncProjections(sql);

    ctx.log.append(sql, {
      eventID: 'e-1',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'note', id: 'n-1' },
      payload: { text: 'sealed' },
    });
  });

  seedTextKey(ctx.store, 'e-1');

  expect(() => ctx.store.transaction((sql) => ctx.log.readPayload(sql, 'e-1'))).toThrow(
    expect.objectContaining({ name: 'DamagedRecordError', eventID: 'e-1' }),
  );
});
