import { expect, test } from 'bun:test';
import type { ReadTransaction, WriteTransaction } from '@heynixie/storage';
import { createTestStore } from '@heynixie/storage/test-utils';
import { sql } from 'kysely';
import invariant from 'tiny-invariant';
import { openLocalKeyRing } from './crypto/open-local-key-ring.ts';
import { EVENTS_OWNER } from './log/events-owner.ts';
import { openEventLog } from './open-event-log.ts';
import { buildOwnedProjections } from './projections/build-owned-projections.ts';
import { KEYED_OWNER, buildKeyedProjection } from './test-utils/build-keyed-projection.ts';
import { NOTES_OWNER, buildNotesProjection } from './test-utils/build-notes-projection.ts';
import type { NotesTables } from './test-utils/build-notes-projection.ts';
import {
  seedDamagedAttachment,
  seedDamagedClear,
  seedDamagedPayload,
  seedErasedFlag,
  seedLostAttachment,
  seedLostKeyCheck,
  seedStaleProjections,
} from './test-utils/index.ts';
import type {
  AppendDraft,
  EventEnvelope,
  EventLog,
  EventsTables,
  OwnedProjections,
  ProjectedEvent,
  Projection,
} from './types.ts';

async function setupTest() {
  const otherRootKey = crypto.getRandomValues(new Uint8Array(32));
  const rootKey = crypto.getRandomValues(new Uint8Array(32));
  const ids = { uuid: () => crypto.randomUUID() };
  const notes = buildNotesProjection(1);

  const store = await createTestStore([EVENTS_OWNER, NOTES_OWNER, KEYED_OWNER]);

  const log = openEventLog({
    keyRing: openLocalKeyRing(rootKey),
    ids,
    projections: [buildOwnedProjections(NOTES_OWNER, [notes])],
    inMemory: [],
  });

  await store.withWriteTransaction((tx) => log.bindKeyRing(tx));

  return {
    store,
    log,
    notes,
    write: <T>(work: (tx: WriteTransaction) => Promise<T>) => store.withWriteTransaction(work),
    read: <T>(work: (tx: ReadTransaction) => Promise<T>) => store.withReadTransaction(work),
    openLog: (projections: readonly OwnedProjections[]) =>
      openEventLog({ keyRing: openLocalKeyRing(rootKey), ids, projections, inMemory: [] }),
    openOtherLog: (projections: readonly OwnedProjections[]) =>
      openEventLog({
        keyRing: openLocalKeyRing(otherRootKey),
        ids,
        projections,
        inMemory: [],
      }),
    readNotes: () =>
      store.withReadTransaction((tx) =>
        NOTES_OWNER.toTables(tx).selectFrom('notes_items').selectAll().orderBy('seq').execute(),
      ),
    readKeyed: () =>
      store.withReadTransaction((tx) =>
        KEYED_OWNER.toTables(tx).selectFrom('keyed_items').selectAll().orderBy('key').execute(),
      ),
    countRows: (table: keyof EventsTables) =>
      store.withReadTransaction(async (tx) => {
        const rows = await EVENTS_OWNER.toTables(tx).selectFrom(table).selectAll().execute();

        return rows.length;
      }),
    readRowBytes: () =>
      store.withReadTransaction(async (tx) => {
        const db = EVENTS_OWNER.toTables(tx);

        const tables: (keyof EventsTables)[] = [
          'events_log',
          'events_keys',
          'events_key_check',
          'events_references',
          'events_attachments',
          'events_derived',
          'events_short_ids',
          'events_projections',
        ];

        const rows = await Promise.all(
          tables.map((table) => db.selectFrom(table).selectAll().execute()),
        );

        const values = rows.flat().flatMap((row) => Object.values(row));

        return Buffer.concat(
          values.map((value) => {
            const bytes = value instanceof Uint8Array ? value : Buffer.from(String(value));

            return bytes;
          }),
        );
      }),
  };
}

test('it appends events in increasing seq order and reads back each envelope', async () => {
  const ctx = await setupTest();

  const envelopes = await ctx.write(async (tx) => [
    await ctx.log.append(tx, {
      eventID: 'e-1',
      atMs: 1000,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'notes.note', id: 'n-1' },
      shortID: 'nte_1abc',
      references: [{ role: 'cause', target: { type: 'reminders.reminder', id: 'r-9' } }],
      clear: { label: 'groceries' },
      payload: { text: 'buy synthetic oats' },
    }),
    await ctx.log.append(tx, {
      eventID: 'e-2',
      atMs: 1001,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'notes.note', id: 'n-2' },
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
      subject: { type: 'notes.note', id: 'n-1' },
      shortID: 'nte_1abc',
      references: [{ role: 'cause', target: { type: 'reminders.reminder', id: 'r-9' } }],
      clear: { label: 'groceries' },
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
      subject: { type: 'notes.note', id: 'n-2' },
      shortID: null,
      references: [],
      clear: {},
      origin: 'native',
      payload: { kind: 'present' },
      attachments: [],
    },
  ]);
});

test('it applies an appended event to the projection that lists its kind in the same transaction', async () => {
  const ctx = await setupTest();

  const inside = await ctx.write(async (tx) => {
    await ctx.log.append(tx, {
      eventID: 'e-1',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'notes.note', id: 'n-1' },
      payload: { text: 'hello' },
    });

    return NOTES_OWNER.toTables(tx).selectFrom('notes_items').selectAll().execute();
  });

  expect(inside).toStrictEqual([{ event_id: 'e-1', seq: 1, text: 'hello', label: null }]);
});

test('it decrypts the payload and attachments it sealed', async () => {
  const ctx = await setupTest();

  await ctx.write((tx) =>
    ctx.log.append(tx, {
      eventID: 'e-1',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'notes.note', id: 'n-1' },
      payload: { text: 'sealed words', nested: { list: [1, true, null] } },
      attachments: [{ attachmentID: 'a-1', bytes: new Uint8Array([0, 1, 2, 250]) }],
    }),
  );

  const read = await ctx.read(async (tx) => ({
    payload: await ctx.log.readPayload(tx, 'e-1'),
    attachment: await ctx.log.readAttachment(tx, 'a-1'),
    envelope: await ctx.log.readEnvelope(tx, 'e-1'),
  }));

  expect(read).toStrictEqual({
    payload: {
      kind: 'present',
      payload: { text: 'sealed words', nested: { list: [1, true, null] } },
    },
    attachment: { kind: 'present', bytes: new Uint8Array([0, 1, 2, 250]) },
    envelope: expect.objectContaining({ attachments: [{ attachmentID: 'a-1', sizeBytes: 4 }] }),
  });
});

test("it stores no plaintext payload or attachment in the log's rows", async () => {
  const ctx = await setupTest();

  await ctx.write((tx) =>
    ctx.log.append(tx, {
      eventID: 'e-1',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'notes.note', id: 'n-1' },
      payload: { secret: 'plaintext-marker-payload' },
      attachments: [
        { attachmentID: 'a-1', bytes: new TextEncoder().encode('plaintext-marker-attachment') },
      ],
    }),
  );

  const bytes = await ctx.readRowBytes();

  expect([
    bytes.includes('plaintext-marker-payload'),
    bytes.includes('plaintext-marker-attachment'),
  ]).toStrictEqual([false, false]);
});

test('it leaves no event, key, short ID, reference or attachment when the transaction rolls back', async () => {
  const ctx = await setupTest();

  const attempt = ctx.write(async (tx) => {
    await ctx.log.append(tx, {
      eventID: 'e-1',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'notes.note', id: 'n-1' },
      shortID: 'nte_1abc',
      references: [{ role: 'cause', target: { type: 'reminders.reminder', id: 'r-1' } }],
      payload: { text: 'never kept' },
      attachments: [{ attachmentID: 'a-1', bytes: new Uint8Array([1]) }],
    });

    throw new Error('the feature failed after appending');
  });

  await expect(attempt).rejects.toThrow('the feature failed after appending');

  const tables = [
    'events_log',
    'events_keys',
    'events_short_ids',
    'events_references',
    'events_attachments',
  ] as const;

  const counts = await Promise.all(tables.map((table) => ctx.countRows(table)));
  const notes = await ctx.readNotes();

  expect({ counts, notes }).toStrictEqual({ counts: [0, 0, 0, 0, 0], notes: [] });
});

test.each([
  ['a kind no projection lists', { kind: 'notes.unlisted' }, /no projection lists that kind/u],
  [
    'a kind the log reserves',
    { kind: 'events.erased', subject: { type: 'events.note', id: 'n-1' } },
    /the log owns its kinds/u,
  ],
  ['a malformed kind', { kind: 'Notes' }, /set kind/u],
  ['an empty subject id', { subject: { type: 'notes.note', id: '' } }, /set subject/u],
  [
    "another owner's subject",
    { subject: { type: 'reminders.reminder', id: 'r-1' } },
    /a kind may name only its own owner's subjects/u,
  ],
  ['a subject type with no owner', { subject: { type: 'note', id: 'n-1' } }, /set subject.type/u],
  ['an empty short ID', { shortID: '' }, /set shortID/u],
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
])('it refuses to append %s', async (_name, change, message) => {
  const ctx = await setupTest();

  const draft: AppendDraft = {
    eventID: 'e-1',
    atMs: 1,
    actorID: 'actor-a',
    kind: 'notes.written',
    subject: { type: 'notes.note', id: 'n-1' },
    payload: { text: 'x' },
    ...change,
  };

  await expect(ctx.write((tx) => ctx.log.append(tx, draft))).rejects.toThrow(message);
});

test('it refuses a duplicate event ID', async () => {
  const ctx = await setupTest();

  const draft = {
    eventID: 'e-1',
    atMs: 1,
    actorID: 'actor-a',
    kind: 'notes.written',
    subject: { type: 'notes.note', id: 'n-1' },
    payload: {},
  };

  await ctx.write((tx) => ctx.log.append(tx, draft));

  await expect(ctx.write((tx) => ctx.log.append(tx, draft))).rejects.toThrow();
});

test('it shows a short ID on every event of its subject and resolves it until the subject is erased', async () => {
  const ctx = await setupTest();

  await ctx.write(async (tx) => {
    await ctx.log.append(tx, {
      eventID: 'e-1',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'notes.note', id: 'n-1' },
      shortID: 'nte_1abc',
      payload: { text: 'first' },
    });

    await ctx.log.append(tx, {
      eventID: 'e-2',
      atMs: 2,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'notes.note', id: 'n-1' },
      payload: { text: 'second' },
    });
  });

  const before = await ctx.read(async (tx) => {
    const events = await ctx.log.read(tx, {});

    return {
      shortIDs: events.map((event) => event.shortID),
      resolved: await ctx.log.resolveShortID(tx, 'nte_1abc'),
      unknown: await ctx.log.resolveShortID(tx, 'nte_9zzz'),
    };
  });

  await ctx.write((tx) =>
    ctx.log.erase(
      tx,
      { subject: { type: 'notes.note', id: 'n-1' } },
      { actorID: 'actor-a', atMs: 3 },
    ),
  );

  const after = await ctx.read((tx) => ctx.log.resolveShortID(tx, 'nte_1abc'));

  expect({ before, after }).toStrictEqual({
    before: {
      shortIDs: ['nte_1abc', 'nte_1abc'],
      resolved: { type: 'notes.note', id: 'n-1' },
      unknown: null,
    },
    after: null,
  });
});

test('it counts a short ID as taken while its subject is erased, and an unknown one as free', async () => {
  const ctx = await setupTest();

  await ctx.write(async (tx) => {
    await ctx.log.append(tx, {
      eventID: 'e-1',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'notes.note', id: 'n-1' },
      shortID: 'nte_1abc',
      payload: { text: 'first' },
    });

    await ctx.log.erase(
      tx,
      { subject: { type: 'notes.note', id: 'n-1' } },
      { actorID: 'actor-a', atMs: 2 },
    );
  });

  const taken = await ctx.read(async (tx) => ({
    erased: await ctx.log.probeShortIDTaken(tx, 'nte_1abc'),
    unknown: await ctx.log.probeShortIDTaken(tx, 'nte_9zzz'),
  }));

  expect(taken).toStrictEqual({ erased: true, unknown: false });
});

test('it resolves an imported short ID by its whole text, beside a short ID of the new shape', async () => {
  const ctx = await setupTest();

  await ctx.write(async (tx) => {
    await ctx.log.append(tx, {
      eventID: 'e-1',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'notes.note', id: 'n-1' },
      shortID: 'k3x9m2p7qa',
      payload: {},
    });

    await ctx.log.append(tx, {
      eventID: 'e-2',
      atMs: 2,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'notes.note', id: 'n-2' },
      shortID: 'nte_3k9a',
      payload: {},
    });
  });

  const resolved = await ctx.read(async (tx) => ({
    imported: await ctx.log.resolveShortID(tx, 'k3x9m2p7qa'),
    current: await ctx.log.resolveShortID(tx, 'nte_3k9a'),
    start: await ctx.log.resolveShortID(tx, 'k3x9m'),
  }));

  expect(resolved).toStrictEqual({
    imported: { type: 'notes.note', id: 'n-1' },
    current: { type: 'notes.note', id: 'n-2' },
    start: null,
  });
});

test('it reads the short ID of a subject, and null for a subject with none', async () => {
  const ctx = await setupTest();

  await ctx.write((tx) =>
    ctx.log.append(tx, {
      eventID: 'e-1',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'notes.note', id: 'n-1' },
      shortID: 'nte_1abc',
      payload: {},
    }),
  );

  const read = await ctx.read(async (tx) => ({
    named: await ctx.log.readShortID(tx, { type: 'notes.note', id: 'n-1' }),
    unnamed: await ctx.log.readShortID(tx, { type: 'notes.note', id: 'n-2' }),
  }));

  expect(read).toStrictEqual({ named: 'nte_1abc', unnamed: null });
});

test.each([
  ['a second short ID for the subject', 'n-1', 'nte_1xyz', /already has the short ID nte_1abc/u],
  ['a short ID another subject holds', 'n-2', 'nte_1abc', /already names notes.note n-1/u],
])('it refuses %s and writes nothing', async (_name, subjectID, shortID, message) => {
  const ctx = await setupTest();

  await ctx.write((tx) =>
    ctx.log.append(tx, {
      eventID: 'e-1',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'notes.note', id: 'n-1' },
      shortID: 'nte_1abc',
      payload: {},
    }),
  );

  const attempt = ctx.write((tx) =>
    ctx.log.append(tx, {
      eventID: 'e-2',
      atMs: 2,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'notes.note', id: subjectID },
      shortID,
      payload: {},
    }),
  );

  await expect(attempt).rejects.toThrow(message);

  const count = await ctx.countRows('events_log');

  expect(count).toBe(1);
});

test('#readHeadSeq reads 0 for a log with no events', async () => {
  const ctx = await setupTest();
  const headSeq = await ctx.read((tx) => ctx.log.readHeadSeq(tx));

  expect(headSeq).toBe(0);
});

test('#readHeadSeq reads the seq of the newest event, counting the record an erasure appends', async () => {
  const ctx = await setupTest();

  await ctx.write(async (tx) => {
    await ctx.log.append(tx, {
      eventID: 'e-1',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'notes.note', id: 'n-1' },
      payload: {},
    });
  });

  await ctx.write((tx) => ctx.log.erase(tx, { eventID: 'e-1' }, { actorID: 'actor-a', atMs: 2 }));

  const envelopes = await ctx.read((tx) => ctx.log.read(tx, { afterSeq: 0, limit: 10 }));
  const headSeq = await ctx.read((tx) => ctx.log.readHeadSeq(tx));

  expect(envelopes.map((envelope) => [envelope.kind, envelope.seq])).toStrictEqual([
    ['notes.written', expect.any(Number)],
    ['events.erased', headSeq],
  ]);
});

test('it reads a subject as unknown with no event, present while one is, and erased once none is', async () => {
  const ctx = await setupTest();

  await ctx.write(async (tx) => {
    for (const eventID of ['e-1', 'e-2']) {
      await ctx.log.append(tx, {
        eventID,
        atMs: 1,
        actorID: 'actor-a',
        kind: 'notes.written',
        subject: { type: 'notes.note', id: 'n-1' },
        payload: {},
      });
    }
  });

  const readNoteState = () =>
    ctx.read((tx) => ctx.log.readSubjectState(tx, { type: 'notes.note', id: 'n-1' }));

  const never = await ctx.read((tx) =>
    ctx.log.readSubjectState(tx, { type: 'notes.note', id: 'none' }),
  );

  const otherType = await ctx.read((tx) =>
    ctx.log.readSubjectState(tx, { type: 'notes.folder', id: 'n-1' }),
  );

  const beforeAny = await readNoteState();

  await ctx.write((tx) => ctx.log.erase(tx, { eventID: 'e-1' }, { actorID: 'actor-a', atMs: 2 }));

  const afterOne = await readNoteState();

  await ctx.write((tx) => ctx.log.erase(tx, { eventID: 'e-2' }, { actorID: 'actor-a', atMs: 3 }));

  const afterBoth = await readNoteState();

  expect({ never, otherType, beforeAny, afterOne, afterBoth }).toStrictEqual({
    never: 'unknown',
    otherType: 'unknown',
    beforeAny: 'present',
    afterOne: 'present',
    afterBoth: 'erased',
  });
});

test('it reports a subject as erased only once every event of it is erased', async () => {
  const ctx = await setupTest();

  await ctx.write(async (tx) => {
    for (const eventID of ['e-1', 'e-2']) {
      await ctx.log.append(tx, {
        eventID,
        atMs: 1,
        actorID: 'actor-a',
        kind: 'notes.written',
        subject: { type: 'notes.note', id: 'n-1' },
        payload: {},
      });
    }
  });

  const readSubjectErased = () =>
    ctx.read((tx) => ctx.log.readIsErased(tx, { type: 'notes.note', id: 'n-1' }));

  const never = await ctx.read((tx) =>
    ctx.log.readIsErased(tx, { type: 'notes.note', id: 'none' }),
  );

  const beforeAny = await readSubjectErased();

  await ctx.write((tx) => ctx.log.erase(tx, { eventID: 'e-1' }, { actorID: 'actor-a', atMs: 2 }));

  const afterOne = await readSubjectErased();

  await ctx.write((tx) => ctx.log.erase(tx, { eventID: 'e-2' }, { actorID: 'actor-a', atMs: 3 }));

  expect({ never, beforeAny, afterOne, afterBoth: await readSubjectErased() }).toStrictEqual({
    never: false,
    beforeAny: false,
    afterOne: false,
    afterBoth: true,
  });
});

test('it reports a subject as erased after a seq only when one of its events was erased after it', async () => {
  const ctx = await setupTest();

  const subject = { type: 'notes.note', id: 'n-1' };
  const by = { actorID: 'actor-a', atMs: 2 };

  const writeNote = (eventID: string) =>
    ctx.write((tx) =>
      ctx.log.append(tx, {
        eventID,
        atMs: 1,
        actorID: 'actor-a',
        kind: 'notes.written',
        subject,
        payload: {},
      }),
    );

  const readErasedAfter = (seq: number) => ctx.read((tx) => ctx.log.readIsErased(tx, subject, seq));

  const written = await writeNote('e-1');

  await ctx.write((tx) => ctx.log.erase(tx, { subject }, by));

  const firstErasedSeq = await ctx.read((tx) => ctx.log.readHeadSeq(tx));
  const sinceWritten = await readErasedAfter(written.seq);

  await ctx.write((tx) => ctx.log.erase(tx, { subject }, by));

  const sinceErased = await readErasedAfter(firstErasedSeq);

  await writeNote('e-2');

  const whileWrittenAgain = await readErasedAfter(written.seq);

  await ctx.write((tx) => ctx.log.erase(tx, { subject }, by));

  expect({
    sinceWritten,
    sinceErased,
    whileWrittenAgain,
    sinceErasedAgain: await readErasedAfter(firstErasedSeq),
  }).toStrictEqual({
    sinceWritten: true,
    sinceErased: false,
    whileWrittenAgain: false,
    sinceErasedAgain: true,
  });
});

test('it refuses to read a payload or attachment under a key ring the log was not bound to', async () => {
  const ctx = await setupTest();

  const other = ctx.openOtherLog([]);

  await ctx.write((tx) =>
    ctx.log.append(tx, {
      eventID: 'e-1',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'notes.note', id: 'n-1' },
      payload: { text: 'x' },
    }),
  );

  await expect(ctx.read((tx) => other.readPayload(tx, 'e-1'))).rejects.toThrow(
    'cannot read a payload: the key ring is not the one this log was bound to',
  );

  await expect(ctx.read((tx) => other.readAttachment(tx, 'a-1'))).rejects.toThrow(
    'cannot read an attachment: the key ring is not the one this log was bound to',
  );
});

test('it reports the key ring check as unbound, then matched for the bound key and mismatched for another', async () => {
  const otherRootKey = crypto.getRandomValues(new Uint8Array(32));
  const rootKey = crypto.getRandomValues(new Uint8Array(32));

  const store = await createTestStore([EVENTS_OWNER]);

  const keyRing = openLocalKeyRing(rootKey);
  const ids = { uuid: () => crypto.randomUUID() };
  const log = openEventLog({ keyRing, ids, projections: [], inMemory: [] });

  const other = openEventLog({
    keyRing: openLocalKeyRing(otherRootKey),
    ids,
    projections: [],
    inMemory: [],
  });

  const checks = await store.withWriteTransaction(async (tx) => ({
    before: await log.checkKeyRing(tx),
    bind: await log.bindKeyRing(tx),
    again: await log.bindKeyRing(tx),
    same: await log.checkKeyRing(tx),
    other: await other.checkKeyRing(tx),
  }));

  expect(checks).toStrictEqual({
    before: { kind: 'unbound' },
    bind: { kind: 'bound' },
    again: { kind: 'already-bound' },
    same: { kind: 'matched' },
    other: { kind: 'mismatched' },
  });
});

test('it refuses to append to a log whose key ring is not bound yet', async () => {
  const rootKey = crypto.getRandomValues(new Uint8Array(32));

  const store = await createTestStore([EVENTS_OWNER, NOTES_OWNER]);

  const log = openEventLog({
    keyRing: openLocalKeyRing(rootKey),
    ids: { uuid: () => crypto.randomUUID() },
    projections: [buildOwnedProjections(NOTES_OWNER, [buildNotesProjection(1)])],
    inMemory: [],
  });

  await expect(
    store.withWriteTransaction((tx) =>
      log.append(tx, {
        eventID: 'e-1',
        atMs: 1,
        actorID: 'actor-a',
        kind: 'notes.written',
        subject: { type: 'notes.note', id: 'n-1' },
        payload: { text: 'x' },
      }),
    ),
  ).rejects.toThrow('bind the key ring before the first write');
});

test('it refuses to append, erase, sync or replay under a key ring the log was not bound to', async () => {
  const ctx = await setupTest();

  const other = ctx.openOtherLog([buildOwnedProjections(NOTES_OWNER, [ctx.notes])]);

  await ctx.write((tx) =>
    ctx.log.append(tx, {
      eventID: 'e-1',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'notes.note', id: 'n-1' },
      payload: { text: 'x' },
    }),
  );

  const attempts = [
    ctx.write((tx) =>
      other.append(tx, {
        eventID: 'e-2',
        atMs: 2,
        actorID: 'actor-a',
        kind: 'notes.written',
        subject: { type: 'notes.note', id: 'n-2' },
        payload: { text: 'y' },
      }),
    ),
    ctx.write((tx) => other.erase(tx, { eventID: 'e-1' }, { actorID: 'actor-a', atMs: 3 })),
    ctx.write((tx) => other.syncProjections(tx)),
    ctx.write((tx) => other.replayInMemory(tx)),
  ];

  const outcomes = await Promise.allSettled(attempts);

  expect(outcomes).toSatisfyAll(
    (outcome: PromiseSettledResult<unknown>) =>
      outcome.status === 'rejected' &&
      String(outcome.reason).includes('the key ring is not the one this log was bound to'),
  );

  const events = await ctx.read((tx) => ctx.log.read(tx, {}));

  expect(events.map((event) => event.eventID)).toStrictEqual(['e-1']);
});

test('it reads a payload with a flipped bit as damaged, never as erased or missing', async () => {
  const ctx = await setupTest();

  await ctx.write(async (tx) => {
    await ctx.log.append(tx, {
      eventID: 'e-1',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'notes.note', id: 'n-1' },
      payload: { text: 'x' },
    });
  });

  await seedDamagedPayload(ctx.store, 'e-1');

  const read = await ctx.read(async (tx) => ({
    payload: await ctx.log.readPayload(tx, 'e-1'),
    envelope: await ctx.log.readEnvelope(tx, 'e-1'),
  }));

  expect({ payload: read.payload, state: read.envelope?.payload }).toStrictEqual({
    payload: {
      kind: 'damaged',
      detail: expect.stringMatching(/^event e-1 is damaged: its payload could not be opened/u),
    },
    state: { kind: 'present' },
  });
});

test('#readPayloads gives each event of a mixed batch its own outcome, once for a repeated ID', async () => {
  const ctx = await setupTest();

  await ctx.write(async (tx) => {
    for (const note of ['present', 'erased', 'flipped', 'stripped']) {
      await ctx.log.append(tx, {
        eventID: note,
        atMs: 1,
        actorID: 'actor-a',
        kind: 'notes.written',
        subject: { type: 'notes.note', id: note },
        payload: { text: note },
        attachments: [
          { attachmentID: `${note}-z`, bytes: new Uint8Array([1]) },
          { attachmentID: `${note}-a`, bytes: new Uint8Array([2]) },
        ],
      });
    }

    await ctx.log.erase(tx, { eventID: 'erased' }, { actorID: 'actor-a', atMs: 9 });
  });

  await seedDamagedPayload(ctx.store, 'flipped');
  await seedLostAttachment(ctx.store, 'stripped-a');

  const payloads = await ctx.read((tx) =>
    ctx.log.readPayloads(tx, ['flipped', 'present', 'absent', 'stripped', 'erased', 'present']),
  );

  expect([...payloads]).toStrictEqual([
    [
      'flipped',
      {
        kind: 'damaged',
        detail: expect.stringMatching(
          /^event flipped is damaged: its payload could not be opened/u,
        ),
      },
    ],
    ['present', { kind: 'present', payload: { text: 'present' } }],
    ['absent', { kind: 'missing' }],
    [
      'stripped',
      {
        kind: 'damaged',
        detail: 'event stripped is damaged: it was written with 2 attachments but 1 remain',
      },
    ],
    ['erased', { kind: 'erased', erasedAtMs: 9, why: 'forget' }],
  ]);
});

test('#readPayloads opens nothing for an empty list', async () => {
  const ctx = await setupTest();
  const payloads = await ctx.read((tx) => ctx.log.readPayloads(tx, []));

  expect([...payloads]).toStrictEqual([]);
});

test('#readPayloads opens 1,100 events in 10 statements', async () => {
  const ctx = await setupTest();

  const eventIDs = Array.from({ length: 1100 }, (_, index) => `e-${index}`);

  await ctx.write(async (tx) => {
    for (const eventID of eventIDs) {
      await ctx.log.append(tx, {
        eventID,
        atMs: 1,
        actorID: 'actor-a',
        kind: 'notes.written',
        subject: { type: 'notes.note', id: 'n-1' },
        payload: { text: eventID },
      });
    }
  });

  const read = await ctx.read(async (tx) => {
    const recorded = ctx.store.recordStatements();

    const payloads = await ctx.log.readPayloads(tx, eventIDs);

    return { payloads, statements: recorded.length };
  });

  expect([...read.payloads]).toStrictEqual(
    eventIDs.map((eventID) => [eventID, { kind: 'present', payload: { text: eventID } }]),
  );

  // the key check, then the log rows, the attachments and the keys of each of 3 chunks
  expect(read.statements).toBe(10);
});

test('#readPayloads refuses under a key ring that is not bound, or not the bound one', async () => {
  const ctx = await setupTest();

  const other = ctx.openOtherLog([]);

  const unboundStore = await createTestStore([EVENTS_OWNER]);

  await expect(ctx.read((tx) => other.readPayloads(tx, ['e-1']))).rejects.toThrow(
    'cannot read a payload: the key ring is not the one this log was bound to',
  );

  await expect(
    unboundStore.withReadTransaction((tx) => ctx.log.readPayloads(tx, ['e-1'])),
  ).rejects.toThrow('cannot read a payload: bind the key ring before the first write');
});

test('#readPayloads throws a store error, and never reads it as damage', async () => {
  const ctx = await setupTest();

  await ctx.write((tx) => EVENTS_OWNER.toTables(tx).schema.dropTable('events_log').execute());

  await expect(ctx.read((tx) => ctx.log.readPayloads(tx, ['e-1']))).rejects.toThrow(
    'no such table: events_log',
  );
});

test('#readAttachment throws a store error, and never reads it as damage', async () => {
  const ctx = await setupTest();

  await ctx.write((tx) =>
    EVENTS_OWNER.toTables(tx).schema.dropTable('events_attachments').execute(),
  );

  await expect(ctx.read((tx) => ctx.log.readAttachment(tx, 'a-1'))).rejects.toThrow(
    'no such table: events_attachments',
  );
});

test('#readEnvelopes gives each event the envelope that reading it alone gives, and leaves out an ID the log does not hold', async () => {
  const ctx = await setupTest();

  await ctx.write(async (tx) => {
    await ctx.log.append(tx, {
      eventID: 'e-1',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'notes.note', id: 'n-1' },
      shortID: 'nte_1abc',
      references: [
        { role: 'cause', target: { type: 'reminders.reminder', id: 'r-9' } },
        { role: 'copies', target: { type: 'notes.note', id: 'n-0' } },
      ],
      clear: { label: 'seeds' },
      payload: { text: 'sow the beans' },
      attachments: [
        { attachmentID: 'z-first', bytes: new Uint8Array([1]) },
        { attachmentID: 'a-second', bytes: new Uint8Array([2, 3]) },
      ],
    });

    await ctx.log.append(tx, {
      eventID: 'e-2',
      atMs: 2,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'notes.note', id: 'n-2' },
      payload: { text: 'sow the dill' },
    });

    await ctx.log.erase(tx, { eventID: 'e-2' }, { actorID: 'actor-a', atMs: 3 });
  });

  const reads = await ctx.read(async (tx) => ({
    batch: await ctx.log.readEnvelopes(tx, ['e-2', 'absent', 'e-1']),
    first: await ctx.log.readEnvelope(tx, 'e-1'),
    second: await ctx.log.readEnvelope(tx, 'e-2'),
  }));

  expect(Object.fromEntries(reads.batch)).toStrictEqual({
    'e-1': {
      eventID: 'e-1',
      seq: 1,
      atMs: 1,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'notes.note', id: 'n-1' },
      shortID: 'nte_1abc',
      references: [
        { role: 'cause', target: { type: 'reminders.reminder', id: 'r-9' } },
        { role: 'copies', target: { type: 'notes.note', id: 'n-0' } },
      ],
      clear: { label: 'seeds' },
      origin: 'native',
      payload: { kind: 'present' },
      attachments: [
        { attachmentID: 'z-first', sizeBytes: 1 },
        { attachmentID: 'a-second', sizeBytes: 2 },
      ],
    },
    'e-2': {
      eventID: 'e-2',
      seq: 2,
      atMs: 2,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'notes.note', id: 'n-2' },
      shortID: null,
      references: [],
      clear: {},
      origin: 'native',
      payload: { kind: 'erased', erasedAtMs: 3, why: 'forget' },
      attachments: [],
    },
  });

  expect([reads.first, reads.second]).toStrictEqual([
    reads.batch.get('e-1') ?? null,
    reads.batch.get('e-2') ?? null,
  ]);
});

test('#readEnvelopes throws when one record of the batch is damaged', async () => {
  const ctx = await setupTest();

  await ctx.write(async (tx) => {
    for (const eventID of ['e-1', 'e-2']) {
      await ctx.log.append(tx, {
        eventID,
        atMs: 1,
        actorID: 'actor-a',
        kind: 'notes.written',
        subject: { type: 'notes.note', id: eventID },
        payload: { text: 'x' },
        attachments: [{ attachmentID: `photo-of-${eventID}`, bytes: new Uint8Array([1]) }],
      });
    }
  });

  await seedLostAttachment(ctx.store, 'photo-of-e-2');

  await expect(ctx.read((tx) => ctx.log.readEnvelopes(tx, ['e-1', 'e-2']))).rejects.toThrow(
    'event e-2 is damaged',
  );
});

test('it names the event and the cause when a rebuild cannot open a payload', async () => {
  const ctx = await setupTest();

  await ctx.write(async (tx) => {
    await ctx.log.syncProjections(tx);

    await ctx.log.append(tx, {
      eventID: 'e-1',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'notes.note', id: 'n-1' },
      payload: { text: 'x' },
    });
  });

  await seedDamagedPayload(ctx.store, 'e-1');
  await seedStaleProjections(ctx.store);

  const sync = await ctx.write((tx) => ctx.log.syncProjections(tx));

  expect(sync).toStrictEqual({
    kind: 'failed',
    owner: 'notes',
    name: 'items',
    eventID: 'e-1',
    detail: 'payload could not be opened for event e-1',
  });
});

test('it names the damaged event of a rebuild that reads it between whole ones', async () => {
  const ctx = await setupTest();

  await ctx.write(async (tx) => {
    await ctx.log.syncProjections(tx);

    for (const eventID of ['e-1', 'e-2', 'e-3']) {
      await ctx.log.append(tx, {
        eventID,
        atMs: 1,
        actorID: 'actor-a',
        kind: 'notes.written',
        subject: { type: 'notes.note', id: eventID },
        payload: { text: eventID },
      });
    }
  });

  await seedDamagedPayload(ctx.store, 'e-2');
  await seedStaleProjections(ctx.store);

  const sync = await ctx.write((tx) => ctx.log.syncProjections(tx));

  expect(sync).toStrictEqual({
    kind: 'failed',
    owner: 'notes',
    name: 'items',
    eventID: 'e-2',
    detail: 'payload could not be opened for event e-2',
  });
});

test('it reads the keys of a page of events at once in a rebuild', async () => {
  const ctx = await setupTest();

  await ctx.write(async (tx) => {
    await ctx.log.syncProjections(tx);

    for (const eventID of ['e-1', 'e-2', 'e-3']) {
      await ctx.log.append(tx, {
        eventID,
        atMs: 1,
        actorID: 'actor-a',
        kind: 'notes.written',
        subject: { type: 'notes.note', id: eventID },
        payload: { text: eventID },
      });
    }
  });

  await seedStaleProjections(ctx.store);

  const recorded = ctx.store.recordStatements();

  await ctx.write((tx) => ctx.log.syncProjections(tx));

  const keyReads = recorded.filter((statement) => statement.sql.includes('from "events_keys"'));

  const rows = await ctx.readNotes();

  expect({ keyReads: keyReads.length, texts: rows.map((row) => row.text) }).toStrictEqual({
    keyReads: 1,
    texts: ['e-1', 'e-2', 'e-3'],
  });
});

test('it erases one event, keeping its envelope and clear fields, and records the erasure', async () => {
  const ctx = await setupTest();

  await ctx.write((tx) =>
    ctx.log.append(tx, {
      eventID: 'e-1',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'notes.note', id: 'n-1' },
      clear: { label: 'kept' },
      payload: { text: 'gone' },
      attachments: [{ attachmentID: 'a-1', bytes: new Uint8Array([7]) }],
    }),
  );

  const result = await ctx.write((tx) =>
    ctx.log.erase(tx, { eventID: 'e-1' }, { actorID: 'owner-1', atMs: 50 }),
  );

  expect(result).toStrictEqual({ erasedEventIDs: ['e-1'], erasedSubjectTypes: ['notes.note'] });

  const read = await ctx.read(async (tx) => ({
    events: await ctx.log.read(tx, {}),
    payload: await ctx.log.readPayload(tx, 'e-1'),
    attachment: await ctx.log.readAttachment(tx, 'a-1'),
  }));

  expect(read).toStrictEqual({
    events: [
      {
        eventID: 'e-1',
        seq: 1,
        atMs: 1,
        actorID: 'actor-a',
        kind: 'notes.written',
        subject: { type: 'notes.note', id: 'n-1' },
        shortID: null,
        references: [],
        clear: { label: 'kept' },
        origin: 'native',
        payload: { kind: 'erased', erasedAtMs: 50, why: 'forget' },
        attachments: [],
      },
      {
        eventID: expect.any(String),
        seq: 2,
        atMs: 50,
        actorID: 'owner-1',
        kind: 'events.erased',
        subject: { type: 'notes.note', id: 'n-1' },
        shortID: null,
        references: [{ role: 'erases', target: { type: 'events.event', id: 'e-1' } }],
        clear: { count: 1, target: 'event' },
        origin: 'native',
        payload: { kind: 'present' },
        attachments: [],
      },
    ],
    payload: { kind: 'erased', erasedAtMs: 50, why: 'forget' },
    attachment: { kind: 'missing' },
  });

  expect({
    keys: await ctx.countRows('events_keys'),
    notes: await ctx.readNotes(),
  }).toStrictEqual({ keys: 1, notes: [{ event_id: 'e-1', seq: 1, text: null, label: 'kept' }] });
});

test('it erases a subject with every event that copies from it, and nothing else', async () => {
  const ctx = await setupTest();

  await ctx.write(async (tx) => {
    const references = {
      'e-own': [],
      'e-copy': [{ role: 'copies', target: { type: 'notes.note', id: 'n-1' } }],
      'e-cause': [{ role: 'cause', target: { type: 'notes.note', id: 'n-1' } }],
      'e-other': [],
    };

    for (const [eventID, subjectID] of [
      ['e-own', 'n-1'],
      ['e-copy', 'n-2'],
      ['e-cause', 'n-3'],
      ['e-other', 'n-4'],
    ] as const) {
      await ctx.log.append(tx, {
        eventID,
        atMs: 1,
        actorID: 'actor-a',
        kind: 'notes.written',
        subject: { type: 'notes.note', id: subjectID },
        references: references[eventID],
        payload: { text: eventID },
      });
    }
  });

  const result = await ctx.write((tx) =>
    ctx.log.erase(
      tx,
      { subject: { type: 'notes.note', id: 'n-1' } },
      { actorID: 'owner-1', atMs: 9 },
    ),
  );

  const after = await ctx.read(async (tx) => {
    const payloads = await Promise.all(
      ['e-own', 'e-copy', 'e-cause', 'e-other'].map((id) => ctx.log.readPayload(tx, id)),
    );

    const events = await ctx.log.read(tx, {});

    return {
      kinds: payloads.map((payload) => payload.kind),
      records: events
        .filter((event) => event.kind === 'events.erased')
        .map((event) => [event.subject, event.clear]),
    };
  });

  expect({ result, after }).toStrictEqual({
    result: { erasedEventIDs: ['e-own', 'e-copy'], erasedSubjectTypes: ['notes.note'] },
    after: {
      kinds: ['erased', 'erased', 'present', 'present'],
      records: [
        [
          { type: 'notes.note', id: 'n-1' },
          { count: 2, target: 'subject' },
        ],
      ],
    },
  });
});

test('it erases nothing and records nothing for a target with no live events', async () => {
  const ctx = await setupTest();

  const result = await ctx.write((tx) =>
    ctx.log.erase(
      tx,
      { subject: { type: 'notes.note', id: 'none' } },
      { actorID: 'owner-1', atMs: 9 },
    ),
  );

  expect(result).toStrictEqual({ erasedEventIDs: [], erasedSubjectTypes: [] });

  const eventsAgain = await ctx.read((tx) => ctx.log.read(tx, {}));

  expect(eventsAgain).toStrictEqual([]);
});

test("it leaves no erased key, ciphertext or plaintext in the log's rows after erasure", async () => {
  const ctx = await setupTest();

  await ctx.write((tx) =>
    ctx.log.append(tx, {
      eventID: 'e-1',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'notes.note', id: 'n-1' },
      payload: { text: 'erase-marker-payload' },
      attachments: [
        { attachmentID: 'a-1', bytes: new TextEncoder().encode('erase-marker-attachment') },
      ],
    }),
  );

  const sealed = await ctx.read(async (tx) => {
    const db = EVENTS_OWNER.toTables(tx);

    const key = await db.selectFrom('events_keys').select('wrapped').executeTakeFirstOrThrow();
    const log = await db.selectFrom('events_log').select('payload').executeTakeFirstOrThrow();

    const attachment = await db
      .selectFrom('events_attachments')
      .select('content')
      .executeTakeFirstOrThrow();

    return {
      wrapped: Buffer.from(key.wrapped),
      payload: Buffer.from(log.payload ?? []),
      attachment: Buffer.from(attachment.content),
    };
  });

  await ctx.write((tx) => ctx.log.erase(tx, { eventID: 'e-1' }, { actorID: 'owner-1', atMs: 2 }));

  const bytes = await ctx.readRowBytes();

  expect({
    wrappedKey: bytes.includes(sealed.wrapped),
    sealedPayload: bytes.includes(sealed.payload),
    sealedAttachment: bytes.includes(sealed.attachment),
    plaintext: bytes.includes('erase-marker'),
  }).toStrictEqual({
    wrappedKey: false,
    sealedPayload: false,
    sealedAttachment: false,
    plaintext: false,
  });
});

test("it keeps the sealed bytes in the log's rows until erasure, so the erasure check can fail", async () => {
  const ctx = await setupTest();

  await ctx.write(async (tx) => {
    await ctx.log.append(tx, {
      eventID: 'e-1',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'notes.note', id: 'n-1' },
      payload: { text: 'x' },
    });
  });

  const key = await ctx.read((tx) =>
    EVENTS_OWNER.toTables(tx).selectFrom('events_keys').select('wrapped').executeTakeFirstOrThrow(),
  );

  const bytes = await ctx.readRowBytes();

  expect(bytes.includes(Buffer.from(key.wrapped))).toBe(true);
});

test('it reads, erases and reports events of a kind whose feature is not installed', async () => {
  const ctx = await setupTest();

  const withFeature = ctx.openLog([
    buildOwnedProjections(NOTES_OWNER, [
      {
        name: 'gone',
        version: 1,
        kinds: ['gone.thing'],
        reset: () => Promise.resolve(),
        apply: () => Promise.resolve(),
        forget: () => Promise.resolve(),
      },
    ]),
  ]);

  await ctx.write((tx) =>
    withFeature.append(tx, {
      eventID: 'e-gone',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'gone.thing',
      subject: { type: 'gone.thing', id: 'g-1' },
      clear: { tool: 'synthetic.tool' },
      payload: { text: 'from a removed feature' },
    }),
  );

  const read = await ctx.write(async (tx) => ({
    envelope: await ctx.log.readEnvelope(tx, 'e-gone'),
    payload: await ctx.log.readPayload(tx, 'e-gone'),
    erased: await ctx.log.erase(tx, { eventID: 'e-gone' }, { actorID: 'owner-1', atMs: 5 }),
    after: await ctx.log.readPayload(tx, 'e-gone'),
  }));

  expect(read).toStrictEqual({
    envelope: {
      eventID: 'e-gone',
      seq: 1,
      atMs: 1,
      actorID: 'actor-a',
      kind: 'gone.thing',
      subject: { type: 'gone.thing', id: 'g-1' },
      shortID: null,
      references: [],
      clear: { tool: 'synthetic.tool' },
      origin: 'native',
      payload: { kind: 'present' },
      attachments: [],
    },
    payload: { kind: 'present', payload: { text: 'from a removed feature' } },
    erased: { erasedEventIDs: ['e-gone'], erasedSubjectTypes: ['gone.thing'] },
    after: { kind: 'erased', erasedAtMs: 5, why: 'forget' },
  });
});

test('it reads a page after a seq, limited, and filtered by subject', async () => {
  const ctx = await setupTest();

  await ctx.write(async (tx) => {
    for (const [eventID, noteID] of [
      ['e-1', 'n-a'],
      ['e-2', 'n-b'],
      ['e-3', 'n-a'],
      ['e-4', 'n-a'],
    ] as const) {
      await ctx.log.append(tx, {
        eventID,
        atMs: 1,
        actorID: 'actor-a',
        kind: 'notes.written',
        subject: { type: 'notes.note', id: noteID },
        payload: {},
      });
    }
  });

  const pages = await ctx.read(async (tx) => {
    const afterFirst = await ctx.log.read(tx, { afterSeq: 1, limit: 2 });

    const subject = await ctx.log.read(tx, {
      subject: { type: 'notes.note', id: 'n-a' },
      afterSeq: 1,
    });

    return {
      afterFirst: afterFirst.map((event) => event.eventID),
      subject: subject.map((event) => event.eventID),
    };
  });

  expect(pages).toStrictEqual({ afterFirst: ['e-2', 'e-3'], subject: ['e-3', 'e-4'] });
});

test('it reads committed events through a log opened again over the same store, and appends after them', async () => {
  const ctx = await setupTest();

  await ctx.write((tx) =>
    ctx.log.append(tx, {
      eventID: 'e-1',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'notes.note', id: 'n-1' },
      payload: { text: 'durable' },
    }),
  );

  const reopened = ctx.openLog([buildOwnedProjections(NOTES_OWNER, [ctx.notes])]);

  const appended = await ctx.write((tx) =>
    reopened.append(tx, {
      eventID: 'e-2',
      atMs: 2,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'notes.note', id: 'n-2' },
      payload: {},
    }),
  );

  expect({
    seq: appended.seq,
    payload: await ctx.read((tx) => reopened.readPayload(tx, 'e-1')),
  }).toStrictEqual({ seq: 2, payload: { kind: 'present', payload: { text: 'durable' } } });
});

test('it rebuilds a projection whose version changed to the rows the live path left, erasures included', async () => {
  const ctx = await setupTest();

  await ctx.write((tx) => ctx.log.syncProjections(tx));

  await ctx.write(async (tx) => {
    for (const eventID of ['e-1', 'e-2', 'e-3']) {
      await ctx.log.append(tx, {
        eventID,
        atMs: 1,
        actorID: 'actor-a',
        kind: 'notes.written',
        subject: { type: 'notes.note', id: eventID },
        clear: { label: `label-${eventID}` },
        payload: { text: `text-${eventID}` },
      });
    }

    await ctx.log.erase(tx, { eventID: 'e-2' }, { actorID: 'owner-1', atMs: 2 });
  });

  const live = await ctx.readNotes();

  const nextLog = ctx.openLog([buildOwnedProjections(NOTES_OWNER, [buildNotesProjection(2)])]);

  const sync = await ctx.write((tx) => nextLog.syncProjections(tx));

  expect({ sync, rows: await ctx.readNotes() }).toStrictEqual({
    sync: { kind: 'synced', rebuilt: [{ owner: 'notes', name: 'items', throughSeq: 3 }] },
    rows: live,
  });
});

test.each([
  { name: 'none was recorded', recorded: [], installed: 1, expected: { kind: 'same' } },
  { name: 'the recorded one matches', recorded: [2], installed: 2, expected: { kind: 'same' } },
  {
    name: 'the recorded one is lower',
    recorded: [9],
    installed: 10,
    expected: { kind: 'changed' },
  },
  {
    name: 'the recorded one is higher',
    recorded: [10],
    installed: 9,
    expected: { kind: 'newer', owner: 'notes', name: 'items', recorded: 10, installed: 9 },
  },
])('#readProjectionVersions reads $expected.kind when $name', async (row) => {
  const ctx = await setupTest();

  const earlier = ctx.openLog([
    buildOwnedProjections(
      NOTES_OWNER,
      row.recorded.map((version) => buildNotesProjection(version)),
    ),
  ]);

  await ctx.write((tx) => earlier.syncProjections(tx));

  const log = ctx.openLog([
    buildOwnedProjections(NOTES_OWNER, [buildNotesProjection(row.installed)]),
  ]);

  const versions = await ctx.read((tx) => log.readProjectionVersions(tx));

  expect(versions).toStrictEqual(row.expected);
});

test('it skips a projection whose recorded version matches', async () => {
  const ctx = await setupTest();

  await ctx.write((tx) => ctx.log.syncProjections(tx));

  const sync = await ctx.write((tx) => ctx.log.syncProjections(tx));

  expect(sync).toStrictEqual({
    kind: 'synced',
    rebuilt: [],
  });
});

test('it reports a failed rebuild and leaves that projection as it was', async () => {
  const ctx = await setupTest();

  await ctx.write(async (tx) => {
    await ctx.log.syncProjections(tx);

    await ctx.log.append(tx, {
      eventID: 'e-1',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'notes.note', id: 'n-1' },
      payload: { text: 'kept' },
    });
  });

  const failing: Projection<NotesTables> = {
    ...buildNotesProjection(2),
    apply: () => Promise.reject(new Error('synthetic apply failure')),
  };

  const sync = await ctx.write((tx) =>
    ctx.openLog([buildOwnedProjections(NOTES_OWNER, [failing])]).syncProjections(tx),
  );

  expect({ sync, rows: await ctx.readNotes() }).toStrictEqual({
    sync: {
      kind: 'failed',
      owner: 'notes',
      name: 'items',
      eventID: 'e-1',
      detail: 'synthetic apply failure',
    },
    rows: [{ event_id: 'e-1', seq: 1, text: 'kept', label: null }],
  });
});

test('it refuses two projections with the same owner and name', async () => {
  const ctx = await setupTest();

  const log = ctx.openLog([
    buildOwnedProjections(NOTES_OWNER, [buildNotesProjection(1), buildNotesProjection(1)]),
  ]);

  const sync = await ctx.write((tx) => log.syncProjections(tx));

  expect(sync).toStrictEqual({
    kind: 'duplicate-projection',
    owner: 'notes',
    name: 'items',
  });
});

test('it rebuilds every projection at the next sync once the ledger is seeded stale', async () => {
  const ctx = await setupTest();

  await ctx.write(async (tx) => {
    await ctx.log.syncProjections(tx);

    await ctx.log.append(tx, {
      eventID: 'e-1',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'notes.note', id: 'n-1' },
      payload: { text: 'rebuilt' },
    });
  });

  await seedStaleProjections(ctx.store);

  const sync = await ctx.write((tx) => ctx.log.syncProjections(tx));

  expect({ sync, rows: await ctx.readNotes() }).toStrictEqual({
    sync: { kind: 'synced', rebuilt: [{ owner: 'notes', name: 'items', throughSeq: 1 }] },
    rows: [{ event_id: 'e-1', seq: 1, text: 'rebuilt', label: null }],
  });
});

test('it erases past a projection that is left out, and rebuilds its rows once it is back', async () => {
  const ctx = await setupTest();

  const withoutNotes = ctx.openLog([]);

  await ctx.write(async (tx) => {
    await ctx.log.syncProjections(tx);

    await ctx.log.append(tx, {
      eventID: 'e-1',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'notes.note', id: 'n-1' },
      references: [{ role: 'copies', target: { type: 'tasks.task', id: 't-1' } }],
      clear: { label: 'kept' },
      payload: { text: 'copied from the task' },
    });
  });

  const erased = await ctx.write((tx) =>
    withoutNotes.erase(
      tx,
      { subject: { type: 'tasks.task', id: 't-1' } },
      { actorID: 'actor-a', atMs: 2 },
    ),
  );

  const synced = await ctx.write((tx) => ctx.log.syncProjections(tx));

  expect({ erased, synced, notes: await ctx.readNotes() }).toStrictEqual({
    erased: { erasedEventIDs: ['e-1'], erasedSubjectTypes: ['notes.note'] },
    synced: { kind: 'synced', rebuilt: [{ owner: 'notes', name: 'items', throughSeq: 1 }] },
    notes: [{ event_id: 'e-1', seq: 1, text: null, label: 'kept' }],
  });
});

test('it rolls back the whole write, leaving nothing behind, when an append failed inside it and the caller caught the error', async () => {
  const ctx = await setupTest();

  const draft = {
    eventID: 'e-1',
    atMs: 1,
    actorID: 'actor-a',
    kind: 'notes.written',
    subject: { type: 'notes.note', id: 'n-1' },
    payload: { text: 'x' },
  };

  await ctx.write((tx) => ctx.log.append(tx, draft));

  const writing = ctx.write(async (tx) => {
    await ctx.log.append(tx, {
      ...draft,
      eventID: 'e-2',
      subject: { type: 'notes.note', id: 'n-3' },
    });

    await ctx.log
      .append(tx, { ...draft, subject: { type: 'notes.note', id: 'n-2' }, shortID: 'n2abc' })
      .catch(() => null);
  });

  const settled = await Promise.allSettled([writing]);

  expect({
    settled,
    keys: await ctx.countRows('events_keys'),
    shortIDs: await ctx.countRows('events_short_ids'),
  }).toStrictEqual({
    settled: [{ status: 'rejected', reason: expect.any(Error) }],
    keys: 1,
    shortIDs: 0,
  });
});

test.each([
  ['a negative limit', { limit: -1 }, 'set limit to a whole number of 1 or more'],
  ['a zero limit', { limit: 0 }, 'set limit to a whole number of 1 or more'],
  ['a fractional afterSeq', { afterSeq: 1.5 }, 'set afterSeq to a whole number of 0 or more'],
])('it refuses to read with %s', async (_name, query, message) => {
  const ctx = await setupTest();

  await expect(ctx.read((tx) => ctx.log.read(tx, query))).rejects.toThrow(message);
});

test('it refuses to append a draft whose reference is not an object', async () => {
  const ctx = await setupTest();

  const references: unknown = [null];

  const draft: AppendDraft = {
    eventID: 'e-1',
    atMs: 1,
    actorID: 'actor-a',
    kind: 'notes.written',
    subject: { type: 'notes.note', id: 'n-1' },
    payload: {},
    references: [],
  };

  // An untyped caller can send any value, so the log checks each reference's shape.
  const untyped = Object.assign(draft, { references });

  await expect(ctx.write((tx) => ctx.log.append(tx, untyped))).rejects.toThrow(
    'give each reference a non-empty role and a target',
  );
});

test.each(['references', 'attachments'])(
  'it refuses to append a draft whose %s array has a hole',
  async (field) => {
    const ctx = await setupTest();

    const holey: unknown[] = [];

    const draft: AppendDraft = {
      eventID: 'e-1',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'notes.note', id: 'n-1' },
      payload: {},
    };

    holey.length = 1;

    // An untyped caller can send a sparse array, whose hole a plain every() would skip.
    const untyped = Object.assign(draft, { [field]: holey });

    await expect(ctx.write((tx) => ctx.log.append(tx, untyped))).rejects.toThrow(/give each/u);
  },
);

test('it calls forget once for a live erasure, and not again at the next sync', async () => {
  const ctx = await setupTest();

  const forgotten: string[] = [];

  const counting: Projection<NotesTables> = {
    ...ctx.notes,
    forget: async (tx, event: EventEnvelope) => {
      forgotten.push(event.eventID);

      await ctx.notes.forget(tx, event);
    },
  };

  const log = ctx.openLog([buildOwnedProjections(NOTES_OWNER, [counting])]);

  await ctx.write(async (tx) => {
    await log.syncProjections(tx);

    await log.append(tx, {
      eventID: 'e-1',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'notes.note', id: 'n-1' },
      payload: { text: 'x' },
    });

    await log.erase(tx, { eventID: 'e-1' }, { actorID: 'actor-a', atMs: 2 });
  });

  await ctx.write((tx) => log.syncProjections(tx));

  expect(forgotten).toStrictEqual(['e-1']);
});

test('it gives a projection the same payload values live as in a rebuild', async () => {
  const ctx = await setupTest();

  const seen: boolean[] = [];

  const watching: Projection<NotesTables> = {
    ...ctx.notes,
    apply: async (tx, event: ProjectedEvent) => {
      seen.push(Object.is(event.data['value'], -0));

      await ctx.notes.apply(tx, event);
    },
  };

  const log = ctx.openLog([buildOwnedProjections(NOTES_OWNER, [watching])]);

  await ctx.write(async (tx) => {
    await log.syncProjections(tx);

    await log.append(tx, {
      eventID: 'e-1',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'notes.note', id: 'n-1' },
      payload: { text: 'x', value: -0 },
    });
  });

  await seedStaleProjections(ctx.store);

  await ctx.write((tx) => log.syncProjections(tx));

  expect(seen).toStrictEqual([false, false]);
});

test('it rebuilds a projection that replaces rows by key to the rows live work left', async () => {
  const ctx = await setupTest();

  const keyed = buildKeyedProjection(1);
  const log = ctx.openLog([buildOwnedProjections(KEYED_OWNER, [keyed])]);

  // k-1 loses its last set, as a replaced timer does. k-2 loses an earlier set after a later one.
  await ctx.write(async (tx) => {
    await log.syncProjections(tx);

    for (const [index, [eventID, key]] of [
      ['e-1', 'k-1'],
      ['e-2', 'k-1'],
      ['e-3', 'k-2'],
      ['e-4', 'k-2'],
    ].entries()) {
      await log.append(tx, {
        eventID: eventID ?? '',
        atMs: index + 1,
        actorID: 'actor-a',
        kind: 'keyed.set',
        subject: { type: 'keyed.key', id: key ?? '' },
        payload: { value: eventID ?? '' },
      });
    }

    for (const eventID of ['e-2', 'e-3']) {
      await log.erase(tx, { eventID }, { actorID: 'actor-a', atMs: 9 });
    }
  });

  const live = await ctx.readKeyed();

  await ctx.write((tx) =>
    ctx
      .openLog([buildOwnedProjections(KEYED_OWNER, [buildKeyedProjection(2)])])
      .syncProjections(tx),
  );

  expect({ live, rebuilt: await ctx.readKeyed() }).toStrictEqual({
    live: [{ key: 'k-2', set_seq: 4, value: 'e-4' }],
    rebuilt: [{ key: 'k-2', set_seq: 4, value: 'e-4' }],
  });
});

test('it reads the payload of an event marked erased that still holds an attachment as damaged, and refuses its envelope', async () => {
  const ctx = await setupTest();

  await ctx.write(async (tx) => {
    await ctx.log.syncProjections(tx);

    await ctx.log.append(tx, {
      eventID: 'e-1',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'notes.note', id: 'n-1' },
      payload: { text: 'still sealed' },
      attachments: [{ attachmentID: 'a-1', bytes: new Uint8Array([1]) }],
    });
  });

  await seedErasedFlag(ctx.store, 'e-1');
  await seedStaleProjections(ctx.store);

  const damage =
    'event e-1 is damaged: it is marked erased but still holds its key, payload or attachments';

  const payload = await ctx.read((tx) => ctx.log.readPayload(tx, 'e-1'));

  expect(payload).toStrictEqual({ kind: 'damaged', detail: damage });

  await expect(ctx.read((tx) => ctx.log.readEnvelope(tx, 'e-1'))).rejects.toThrow(damage);
  await expect(ctx.read((tx) => ctx.log.read(tx, {}))).rejects.toThrow(damage);

  const sync = await ctx.write((tx) => ctx.log.syncProjections(tx));

  expect(sync).toStrictEqual({
    kind: 'failed',
    owner: 'notes',
    name: 'items',
    eventID: 'e-1',
    detail: damage,
  });
});

test('it reads an event whose attachment row was lost as damaged, naming the event, and refuses its envelope', async () => {
  const ctx = await setupTest();

  await ctx.write(async (tx) => {
    await ctx.log.syncProjections(tx);

    await ctx.log.append(tx, {
      eventID: 'e-1',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'notes.note', id: 'n-1' },
      payload: { text: 'with two files' },
      attachments: [
        { attachmentID: 'a-1', bytes: new Uint8Array([1]) },
        { attachmentID: 'a-2', bytes: new Uint8Array([2]) },
      ],
    });
  });

  await seedLostAttachment(ctx.store, 'a-2');
  await seedStaleProjections(ctx.store);

  const damage = 'event e-1 is damaged: it was written with 2 attachments but 1 remain';

  const reads = await ctx.read(async (tx) => ({
    payload: await ctx.log.readPayload(tx, 'e-1'),
    attachment: await ctx.log.readAttachment(tx, 'a-1'),
  }));

  expect(reads).toStrictEqual({
    payload: { kind: 'damaged', detail: damage },
    attachment: { kind: 'damaged', detail: damage },
  });

  await expect(ctx.read((tx) => ctx.log.readEnvelope(tx, 'e-1'))).rejects.toThrow(damage);
  await expect(ctx.read((tx) => ctx.log.read(tx, {}))).rejects.toThrow(damage);

  const sync = await ctx.write((tx) => ctx.log.syncProjections(tx));

  expect(sync).toStrictEqual({
    kind: 'failed',
    owner: 'notes',
    name: 'items',
    eventID: 'e-1',
    detail: damage,
  });
});

test('it refuses to bind a key ring to a log that holds sealed keys but lost its key check', async () => {
  const ctx = await setupTest();

  const other = ctx.openOtherLog([buildOwnedProjections(NOTES_OWNER, [ctx.notes])]);

  await ctx.write(async (tx) => {
    await ctx.log.append(tx, {
      eventID: 'e-1',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'notes.note', id: 'n-1' },
      payload: { text: 'x' },
    });
  });

  await seedLostKeyCheck(ctx.store);

  const bind = ctx.write((tx) => other.bindKeyRing(tx));

  await expect(bind).rejects.toThrow(
    'cannot bind: the log holds sealed keys but no key check, so it is damaged',
  );

  const checkAgain = await ctx.read((tx) => other.checkKeyRing(tx));

  expect(checkAgain).toStrictEqual({ kind: 'unbound' });
});

test('it reads an attachment with a flipped bit as damaged, and keeps the payload readable', async () => {
  const ctx = await setupTest();

  await ctx.write((tx) =>
    ctx.log.append(tx, {
      eventID: 'e-1',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'notes.note', id: 'n-1' },
      payload: { text: 'x' },
      attachments: [{ attachmentID: 'a-1', bytes: new Uint8Array([1, 2]) }],
    }),
  );

  await seedDamagedAttachment(ctx.store, 'a-1');

  const reads = await ctx.read(async (tx) => ({
    attachment: await ctx.log.readAttachment(tx, 'a-1'),
    payload: await ctx.log.readPayload(tx, 'e-1'),
  }));

  expect(reads).toStrictEqual({
    attachment: {
      kind: 'damaged',
      detail: expect.stringMatching(
        /^event e-1 is damaged: its attachment a-1 could not be opened/u,
      ),
    },
    payload: { kind: 'present', payload: { text: 'x' } },
  });
});

test.each([
  ['a payload with a flipped bit', 'flipped', {}],
  ['a lost attachment row', 'lost-attachment', {}],
  ['clear fields that do not open', 'clear', { mayLeaveQuotes: true }],
] as const)('it erases a subject whose last event has %s', async (_name, damage, told) => {
  const ctx = await setupTest();

  await ctx.write(async (tx) => {
    for (const eventID of ['e-1', 'e-2']) {
      await ctx.log.append(tx, {
        eventID,
        atMs: 1,
        actorID: 'actor-a',
        kind: 'notes.written',
        subject: { type: 'notes.note', id: 'n-1' },
        clear: { label: 'chores' },
        payload: { text: 'sweep the porch' },
        attachments: [{ attachmentID: `of-${eventID}`, bytes: new Uint8Array([1]) }],
      });
    }
  });

  const seeds: Record<string, () => Promise<void>> = {
    flipped: () => seedDamagedPayload(ctx.store, 'e-2'),
    'lost-attachment': () => seedLostAttachment(ctx.store, 'of-e-2'),
    clear: () => seedDamagedClear(ctx.store, 'e-2'),
  };

  await seeds[damage]?.();

  const erased = await ctx.write((tx) =>
    ctx.log.erase(
      tx,
      { subject: { type: 'notes.note', id: 'n-1' } },
      { actorID: 'actor-a', atMs: 2 },
    ),
  );

  const payloads = await ctx.read((tx) => ctx.log.readPayloads(tx, ['e-1', 'e-2']));
  const envelope = await ctx.read((tx) => ctx.log.readEnvelope(tx, 'e-2'));
  const notes = await ctx.readNotes();

  expect({
    erased,
    payloads: Object.fromEntries(payloads),
    state: envelope?.payload.kind,
    texts: notes.map((note) => note.text),

    // The events.erased record keeps the one key left.
    keys: await ctx.countRows('events_keys'),
    attachments: await ctx.countRows('events_attachments'),
  }).toStrictEqual({
    erased: {
      erasedEventIDs: ['e-1', 'e-2'],
      erasedSubjectTypes: ['notes.note'],
      ...told,
    },
    payloads: {
      'e-1': { kind: 'erased', erasedAtMs: 2, why: 'forget' },
      'e-2': { kind: 'erased', erasedAtMs: 2, why: 'forget' },
    },
    state: 'erased',
    texts: [null, null],
    keys: 1,
    attachments: 0,
  });
});

test('it reads what it erases in the same number of statements for 2 events as for 6', async () => {
  const ctx = await setupTest();

  await ctx.write(async (tx) => {
    for (const [subjectID, count] of [
      ['n-few', 2],
      ['n-many', 6],
    ] as const) {
      for (let index = 0; index < count; index += 1) {
        await ctx.log.append(tx, {
          eventID: `${subjectID}-${index}`,
          atMs: 1,
          actorID: 'actor-a',
          kind: 'notes.written',
          subject: { type: 'notes.note', id: subjectID },
          payload: { text: 'sweep the porch' },
        });
      }
    }
  });

  const countReadsBeforeChange = async (subjectID: string) => {
    const statements = ctx.store.recordStatements();

    const erased = await ctx.write((tx) =>
      ctx.log.erase(
        tx,
        { subject: { type: 'notes.note', id: subjectID } },
        { actorID: 'actor-a', atMs: 2 },
      ),
    );

    return {
      erased: erased.erasedEventIDs.length,
      reads: statements.findIndex((statement) => statement.sql.startsWith('delete')),
    };
  };

  const few = await countReadsBeforeChange('n-few');
  const many = await countReadsBeforeChange('n-many');

  expect({ few: few.erased, many }).toStrictEqual({
    few: 2,
    many: { erased: 6, reads: few.reads },
  });
});

test('#readCopies lists the events not yet erased that record a copy of the subject', async () => {
  const ctx = await setupTest();

  await ctx.write(async (tx) => {
    const references = {
      'e-own': [],
      'e-copy': [{ role: 'copies', target: { type: 'notes.note', id: 'n-1' } }],
      'e-gone': [{ role: 'copies', target: { type: 'notes.note', id: 'n-1' } }],
      'e-cause': [{ role: 'cause', target: { type: 'notes.note', id: 'n-1' } }],
    };

    for (const [eventID, subjectID] of [
      ['e-own', 'n-1'],
      ['e-copy', 'n-2'],
      ['e-gone', 'n-3'],
      ['e-cause', 'n-4'],
    ] as const) {
      await ctx.log.append(tx, {
        eventID,
        atMs: 1,
        actorID: 'actor-a',
        kind: 'notes.written',
        subject: { type: 'notes.note', id: subjectID },
        references: references[eventID],
        payload: { text: eventID },
      });
    }

    await ctx.log.erase(tx, { eventID: 'e-gone' }, { actorID: 'owner-1', atMs: 9 });
  });

  const copies = await ctx.read((tx) => ctx.log.readCopies(tx, { type: 'notes.note', id: 'n-1' }));

  expect(copies).toStrictEqual(['e-copy']);
});

test('#readQuotes lists the events not yet erased that quote the subject, and no copy', async () => {
  const ctx = await setupTest();

  await ctx.write(async (tx) => {
    const references = {
      'e-quote': [{ role: 'quotes', target: { type: 'notes.note', id: 'n-1' } }],
      'e-gone': [{ role: 'quotes', target: { type: 'notes.note', id: 'n-1' } }],
      'e-copy': [{ role: 'copies', target: { type: 'notes.note', id: 'n-1' } }],
    };

    for (const [eventID, subjectID] of [
      ['e-quote', 'n-2'],
      ['e-gone', 'n-3'],
      ['e-copy', 'n-4'],
    ] as const) {
      await ctx.log.append(tx, {
        eventID,
        atMs: 1,
        actorID: 'actor-a',
        kind: 'notes.written',
        subject: { type: 'notes.note', id: subjectID },
        references: references[eventID],
        payload: { text: eventID },
      });
    }

    await ctx.log.erase(tx, { eventID: 'e-gone' }, { actorID: 'owner-1', atMs: 9 });
  });

  const quotes = await ctx.read((tx) => ctx.log.readQuotes(tx, { type: 'notes.note', id: 'n-1' }));

  expect(quotes).toStrictEqual(['e-quote']);
});

test('#eraseQuotes erases what quotes the subject, and what quotes a subject left with nothing', async () => {
  const ctx = await setupTest();

  const quoting = await ctx.write(async (tx) => {
    for (const [eventID, subjectID, role, targetID] of [
      ['e-source', 'n-1', null, null],
      ['e-quote', 'n-2', 'quotes', 'n-1'],
      ['e-quote-of-quote', 'n-3', 'quotes', 'n-2'],
      ['e-busy-quote', 'n-4', 'quotes', 'n-1'],
      ['e-busy-own', 'n-4', null, null],
      ['e-quote-of-busy', 'n-5', 'quotes', 'n-4'],
      ['e-copy', 'n-6', 'copies', 'n-1'],
    ] as const) {
      await ctx.log.append(tx, {
        eventID,
        atMs: 1,
        actorID: 'actor-a',
        kind: 'notes.written',
        subject: { type: 'notes.note', id: subjectID },
        references: role === null ? [] : [{ role, target: { type: 'notes.note', id: targetID } }],
        payload: { text: eventID },
      });
    }

    return ctx.log.eraseQuotes(
      tx,
      { type: 'notes.note', id: 'n-1' },
      { actorID: 'system/kernel', atMs: 9 },
    );
  });

  expect(quoting.erasedEventIDs.toSorted()).toStrictEqual([
    'e-busy-quote',
    'e-quote',
    'e-quote-of-quote',
  ]);
});

test('#eraseQuotes returns the subject type of each event it erases, and not the quoted type', async () => {
  const ctx = await setupTest();

  const quoting = await ctx.write(async (tx) => {
    for (const [eventID, subject, quoted] of [
      ['e-source', { type: 'notes.bed', id: 'b-1' }, null],
      ['e-quote', { type: 'notes.note', id: 'n-1' }, { type: 'notes.bed', id: 'b-1' }],
      ['e-quote-of-quote', { type: 'notes.plan', id: 'p-1' }, { type: 'notes.note', id: 'n-1' }],
    ] as const) {
      await ctx.log.append(tx, {
        eventID,
        atMs: 1,
        actorID: 'actor-a',
        kind: 'notes.written',
        subject,
        references: quoted === null ? [] : [{ role: 'quotes', target: quoted }],
        payload: { text: eventID },
      });
    }

    return ctx.log.eraseQuotes(
      tx,
      { type: 'notes.bed', id: 'b-1' },
      { actorID: 'system/kernel', atMs: 9 },
    );
  });

  expect({
    erasedEventIDs: quoting.erasedEventIDs.toSorted(),
    erasedSubjectTypes: quoting.erasedSubjectTypes.toSorted(),
  }).toStrictEqual({
    erasedEventIDs: ['e-quote', 'e-quote-of-quote'],
    erasedSubjectTypes: ['notes.note', 'notes.plan'],
  });
});

test('#eraseQuotes leaves a damaged event that quotes the subject, erases the others and names it', async () => {
  const ctx = await setupTest();

  await ctx.write(async (tx) => {
    for (const [eventID, subjectID] of [
      ['e-torn-payload', 'n-2'],
      ['e-torn-clear', 'n-3'],
      ['e-torn-photo', 'n-5'],
      ['e-quote', 'n-4'],
    ] as const) {
      await ctx.log.append(tx, {
        eventID,
        atMs: 1,
        actorID: 'actor-a',
        kind: 'notes.written',
        subject: { type: 'notes.note', id: subjectID },
        references: [{ role: 'quotes', target: { type: 'notes.note', id: 'n-1' } }],
        payload: { text: eventID },
        attachments: [{ attachmentID: `of-${eventID}`, bytes: new Uint8Array([1]) }],
      });
    }
  });

  await seedDamagedPayload(ctx.store, 'e-torn-payload');
  await seedDamagedClear(ctx.store, 'e-torn-clear');
  await seedDamagedAttachment(ctx.store, 'of-e-torn-photo');

  const subject = { type: 'notes.note', id: 'n-1' };

  const quoting = await ctx.write((tx) =>
    ctx.log.eraseQuotes(tx, subject, { actorID: 'system/kernel', atMs: 9 }),
  );

  const left = await ctx.read((tx) => ctx.log.readQuotes(tx, subject));

  expect({ quoting, left }).toStrictEqual({
    quoting: {
      erasedEventIDs: ['e-quote'],
      erasedSubjectTypes: ['notes.note'],
      leftEventIDs: ['e-torn-payload', 'e-torn-clear', 'e-torn-photo'],
    },
    left: ['e-torn-payload', 'e-torn-clear', 'e-torn-photo'],
  });
});

test('#readPresent lists the events of the subject not yet erased, a damaged one among them', async () => {
  const ctx = await setupTest();

  await ctx.write(async (tx) => {
    for (const [eventID, subjectID] of [
      ['e-1', 'n-1'],
      ['e-2', 'n-1'],
      ['e-3', 'n-1'],
      ['e-other', 'n-2'],
    ] as const) {
      await ctx.log.append(tx, {
        eventID,
        atMs: 1,
        actorID: 'actor-a',
        kind: 'notes.written',
        subject: { type: 'notes.note', id: subjectID },
        payload: { text: eventID },
      });
    }

    await ctx.log.erase(tx, { eventID: 'e-1' }, { actorID: 'owner-1', atMs: 9 });
  });

  await seedDamagedClear(ctx.store, 'e-2');

  const present = await ctx.read((tx) =>
    ctx.log.readPresent(tx, { type: 'notes.note', id: 'n-1' }),
  );

  expect(present).toStrictEqual(['e-2', 'e-3']);
});

test('it erases an event whose lost clear fields one projection needs, and tells the others', async () => {
  const ctx = await setupTest();

  const strict: Projection<NotesTables> = {
    ...ctx.notes,
    name: 'strict',

    // The other projection writes the same table, so a rebuild of this one leaves its rows.
    reset: () => Promise.resolve(),
    forget: () => Promise.reject(new Error('the label is missing')),
  };

  const log = ctx.openLog([
    buildOwnedProjections(NOTES_OWNER, [strict, { ...ctx.notes, apply: () => Promise.resolve() }]),
  ]);

  await ctx.write((tx) =>
    log.append(tx, {
      eventID: 'e-1',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'notes.note', id: 'n-1' },
      payload: { text: 'sweep the porch' },
    }),
  );

  await seedDamagedClear(ctx.store, 'e-1');

  const erased = await ctx.write((tx) =>
    log.erase(tx, { eventID: 'e-1' }, { actorID: 'actor-a', atMs: 2 }),
  );

  const notes = await ctx.readNotes();

  expect({ erased, texts: notes.map((note) => note.text) }).toStrictEqual({
    erased: { erasedEventIDs: ['e-1'], erasedSubjectTypes: ['notes.note'], mayLeaveQuotes: true },
    texts: [null],
  });
});

test('it rebuilds a projection that needs clear fields an erased event lost', async () => {
  const ctx = await setupTest();

  const strict: Projection<NotesTables> = {
    ...ctx.notes,
    forget: (db, event) =>
      event.clear['label'] === undefined
        ? Promise.reject(new Error('the label is missing'))
        : ctx.notes.forget(db, event),
  };

  const log = ctx.openLog([buildOwnedProjections(NOTES_OWNER, [strict])]);

  await ctx.write(async (tx) => {
    for (const eventID of ['e-1', 'e-2']) {
      await log.append(tx, {
        eventID,
        atMs: 1,
        actorID: 'actor-a',
        kind: 'notes.written',
        subject: { type: 'notes.note', id: eventID },
        clear: { label: 'chores' },
        payload: { text: eventID },
      });
    }
  });

  await seedDamagedClear(ctx.store, 'e-1');

  await ctx.write((tx) => log.erase(tx, { eventID: 'e-1' }, { actorID: 'actor-a', atMs: 2 }));

  await seedStaleProjections(ctx.store);

  const sync = await ctx.write((tx) => log.syncProjections(tx));
  const envelope = await ctx.read((tx) => log.readEnvelope(tx, 'e-1'));
  const notes = await ctx.readNotes();

  expect({
    sync: sync.kind,
    clear: envelope?.clear,
    isClearLost: envelope?.isClearLost,
    texts: notes.map((note) => note.text),
  }).toStrictEqual({ sync: 'synced', clear: {}, isClearLost: true, texts: ['e-2'] });
});

test('it erases no record when the store refuses what a projection writes about an event with lost clear fields', async () => {
  const ctx = await setupTest();

  await ctx.write((tx) =>
    ctx.log.append(tx, {
      eventID: 'e-1',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'notes.note', id: 'n-1' },
      payload: { text: 'sweep the porch' },
    }),
  );

  await seedDamagedClear(ctx.store, 'e-1');

  await ctx.write(async (tx) => {
    await sql`
      create trigger jam_notes before update on notes_items
      begin select raise(abort, 'the disk is full'); end
    `.execute(NOTES_OWNER.toTables(tx));
  });

  const before = await ctx.readRowBytes();

  const erasing = ctx.write((tx) =>
    ctx.log.erase(tx, { eventID: 'e-1' }, { actorID: 'actor-a', atMs: 2 }),
  );

  await expect(erasing).rejects.toThrow('the disk is full');

  const after = await ctx.readRowBytes();

  expect(after.equals(before)).toBe(true);
});

test.each([
  ['its own event', { type: 'notes.note', id: 'n-1' }],
  ['a copy of it', { type: 'notes.note', id: 'n-source' }],
] as const)(
  'it erases a subject when %s is marked erased but still holds an attachment',
  async (_name, subject) => {
    const ctx = await setupTest();

    await ctx.write((tx) =>
      ctx.log.append(tx, {
        eventID: 'e-1',
        atMs: 1,
        actorID: 'actor-a',
        kind: 'notes.written',
        subject: { type: 'notes.note', id: 'n-1' },
        references: [{ role: 'copies', target: { type: 'notes.note', id: 'n-source' } }],
        payload: { text: 'sweep the porch' },
        attachments: [{ attachmentID: 'a-1', bytes: new Uint8Array([1]) }],
      }),
    );

    await seedErasedFlag(ctx.store, 'e-1');

    const by = { actorID: 'actor-a', atMs: 2 };

    const erased = await ctx.write((tx) => ctx.log.erase(tx, { subject }, by));
    const again = await ctx.write((tx) => ctx.log.erase(tx, { subject }, by));
    const payload = await ctx.read((tx) => ctx.log.readPayload(tx, 'e-1'));

    expect({
      erased: erased.erasedEventIDs,
      again: again.erasedEventIDs,
      payload,
      attachments: await ctx.countRows('events_attachments'),
    }).toStrictEqual({
      erased: ['e-1'],
      again: [],
      payload: { kind: 'erased', erasedAtMs: 2, why: 'forget' },
      attachments: 0,
    });
  },
);

test.each([
  { failure: 'the store refuses a write', reason: 'the disk is full' },
  { failure: 'the key ring is wrong', reason: 'the key ring is not the one' },
  { failure: 'the log lost its key check', reason: 'bind the key ring' },
])('it erases no record of a damaged subject when $failure', async (row) => {
  const ctx = await setupTest();

  await ctx.write(async (tx) => {
    for (const eventID of ['e-1', 'e-2']) {
      await ctx.log.append(tx, {
        eventID,
        atMs: 1,
        actorID: 'actor-a',
        kind: 'notes.written',
        subject: { type: 'notes.note', id: 'n-1' },
        payload: { text: eventID },
      });
    }
  });

  await seedDamagedPayload(ctx.store, 'e-2');

  // The store fails at the last event, once the first is already erased in the same write.
  const seeds: Record<string, () => Promise<EventLog>> = {
    'the store refuses a write': async () => {
      await ctx.write(async (tx) => {
        await sql`
          create trigger fill_disk before update on events_log when old.event_id = 'e-2'
          begin select raise(abort, 'the disk is full'); end
        `.execute(EVENTS_OWNER.toTables(tx));
      });

      return ctx.log;
    },
    'the key ring is wrong': () =>
      Promise.resolve(ctx.openOtherLog([buildOwnedProjections(NOTES_OWNER, [ctx.notes])])),
    'the log lost its key check': async () => {
      await seedLostKeyCheck(ctx.store);

      return ctx.log;
    },
  };

  const log = await seeds[row.failure]?.();

  invariant(log !== undefined, 'each failure has a seed');

  const before = await ctx.readRowBytes();

  const erasing = ctx.write((tx) =>
    log.erase(tx, { subject: { type: 'notes.note', id: 'n-1' } }, { actorID: 'actor-a', atMs: 2 }),
  );

  await expect(erasing).rejects.toThrow(row.reason);

  const after = await ctx.readRowBytes();

  expect(after.equals(before)).toBe(true);
});

test('it reads the ledger once for two owners with the same projection name', async () => {
  const ctx = await setupTest();

  await ctx.write((tx) => ctx.log.syncProjections(tx));

  const log = ctx.openLog([
    buildOwnedProjections(NOTES_OWNER, [ctx.notes]),
    buildOwnedProjections(KEYED_OWNER, [buildKeyedProjection(1)]),
  ]);

  const statements = ctx.store.recordStatements();

  const sync = await ctx.write((tx) => log.syncProjections(tx));

  const ledger = statements.filter((query) => query.sql.includes('from "events_projections"'));

  expect({ reads: ledger.length, sync }).toStrictEqual({
    reads: 1,
    sync: { kind: 'synced', rebuilt: [{ owner: 'keyed', name: 'items', throughSeq: 0 }] },
  });
});

test('it checks an empty log once and still resets each new projection', async () => {
  const ctx = await setupTest();

  const resets: string[] = [];

  const log = ctx.openLog([
    buildOwnedProjections(
      NOTES_OWNER,
      ['first', 'second'].map((name) => ({
        version: 1,
        kinds: ctx.notes.kinds,
        apply: ctx.notes.apply,
        forget: ctx.notes.forget,
        name,
        reset: async (db) => {
          resets.push(name);

          await ctx.notes.reset(db);
        },
      })),
    ),
  ]);

  const statements = ctx.store.recordStatements();

  await ctx.write((tx) => log.syncProjections(tx));

  const reads = statements.filter((query) => query.sql.includes('from "events_log"'));

  expect({ reads: reads.length, resets }).toStrictEqual({ reads: 1, resets: ['first', 'second'] });
});

test('it names the projection that cannot read the log on a first sync', async () => {
  const ctx = await setupTest();

  const log = ctx.openLog([
    buildOwnedProjections(NOTES_OWNER, [ctx.notes]),
    buildOwnedProjections(KEYED_OWNER, [buildKeyedProjection(1)]),
  ]);

  await ctx.write((tx) => EVENTS_OWNER.toTables(tx).schema.dropTable('events_log').execute());

  const sync = await ctx.write((tx) => log.syncProjections(tx));

  expect(sync).toStrictEqual({
    kind: 'failed',
    owner: 'notes',
    name: 'items',
    eventID: null,
    detail: expect.stringContaining('events_log'),
  });
});

test('it recognizes the name SQLite stored for an unpaired surrogate on the next sync', async () => {
  const ctx = await setupTest();

  const log = ctx.openLog([
    buildOwnedProjections(NOTES_OWNER, [{ ...ctx.notes, name: 'labels\uD800' }]),
  ]);

  await ctx.write((tx) => log.syncProjections(tx));

  const sync = await ctx.write((tx) => log.syncProjections(tx));

  expect(sync).toStrictEqual({ kind: 'synced', rebuilt: [] });
});

test('it skips the empty log probe for two names that bind to the same SQLite text', async () => {
  const ctx = await setupTest();

  const log = ctx.openLog([
    buildOwnedProjections(NOTES_OWNER, [
      { ...ctx.notes, name: 'labels\uD800' },
      { ...ctx.notes, name: 'labels\uFFFD' },
    ]),
  ]);

  await ctx.write((tx) =>
    ctx.log.append(tx, {
      eventID: 'event-1',
      atMs: 1,
      actorID: 'writer',
      kind: 'notes.written',
      subject: { type: 'notes.note', id: 'first' },
      clear: { label: 'first' },
      payload: { text: 'Weather' },
    }),
  );

  const statements = ctx.store.recordStatements();

  const sync = await ctx.write((tx) => log.syncProjections(tx));

  const reads = statements.filter((query) => query.sql.includes('select "seq" from "events_log"'));

  expect({ reads: reads.length, sync }).toStrictEqual({
    reads: 0,
    sync: { kind: 'synced', rebuilt: [{ owner: 'notes', name: 'labels\uD800', throughSeq: 1 }] },
  });
});
