import { expect, test } from 'bun:test';
import { createTestStore } from '@heynixie/storage/test-utils';
import { openLocalKeyRing } from '../crypto/open-local-key-ring.ts';
import { buildMockEventRecord } from '../test-utils/build-mock-event-record.ts';
import { EVENTS_OWNER } from './events-owner.ts';
import { readEnvelope } from './read-envelope.ts';
import type { EventRecord } from './write-event-record.ts';
import { writeEventRecord } from './write-event-record.ts';

async function setupTest() {
  const store = await createTestStore([EVENTS_OWNER]);

  const writer = {
    keyRing: openLocalKeyRing(crypto.getRandomValues(new Uint8Array(32))),
    ids: { uuid: () => crypto.randomUUID() },
  };

  return {
    store,
    write: (record: EventRecord) =>
      store.withWriteTransaction((tx) => writeEventRecord(tx, writer, record)),
    read: (eventID: string) => store.withReadTransaction((tx) => readEnvelope(tx, eventID)),
  };
}

test.each<readonly [string, Partial<EventRecord>]>([
  ['no short ID on a subject that has one', {}],
  ['a short ID for a new subject', { subject: { type: 'notes.note', id: 'n-2' }, shortID: 'n2x' }],
  ['no short ID on a subject that has none', { subject: { type: 'notes.note', id: 'n-3' } }],
  [
    'references, in the order given',
    {
      references: [
        { role: 'copies', target: { type: 'tasks.task', id: 't-2' } },
        { role: 'cause', target: { type: 'tasks.task', id: 't-1' } },
      ],
    },
  ],
  [
    'attachments, in the order given',
    {
      content: {
        kind: 'present',
        payload: {},
        attachments: [
          { attachmentID: 'b-photo', bytes: new Uint8Array([1, 2, 3]) },
          { attachmentID: 'a-photo', bytes: new Uint8Array([]) },
        ],
        keyID: 'key-1',
      },
    },
  ],
  ['clear fields that JSON changes', { clear: { depth: -0, bed: { rows: [-0, 'é', null] } } }],
  ['a time that SQLite stores as another number', { atMs: -0 }],
  ['text that SQLite stores as other text', { actorID: 'actor-\uD800' }],
  ['a given seq on an import', { seq: 40, origin: 'imported' }],
  [
    'an import erased at a known time',
    { origin: 'imported', content: { kind: 'erased', erasedAtMs: 4000 } },
  ],
  [
    'an import erased at an unknown time',
    { origin: 'imported', content: { kind: 'erased', erasedAtMs: null } },
  ],
])('it returns the envelope the log reads back, with %s', async (_name, fields) => {
  const ctx = await setupTest();

  await ctx.write(buildMockEventRecord({ eventID: 'e-1', shortID: 'n1x' }));

  const written = await ctx.write(buildMockEventRecord({ eventID: 'e-2', ...fields }));
  const read = await ctx.read('e-2');

  expect(read).toStrictEqual(written);
});

test('it leaves out a clear field set to undefined, as the log reads it back', async () => {
  const ctx = await setupTest();

  const clear = { label: 'shed' };

  // The type refuses undefined, so a caller can pass one only from untyped code.
  Object.defineProperty(clear, 'gone', { value: undefined, enumerable: true });

  const written = await ctx.write(buildMockEventRecord({ eventID: 'e-2', clear }));
  const read = await ctx.read('e-2');

  expect([written.clear, read?.clear]).toStrictEqual([{ label: 'shed' }, { label: 'shed' }]);
});

test('it reads no event back after a write', async () => {
  const ctx = await setupTest();

  const statements = ctx.store.recordStatements();

  await ctx.write(buildMockEventRecord());

  const reads = statements
    .map((statement) => statement.sql)
    .filter((sql) => sql.startsWith('select'));

  expect(reads).toStrictEqual([expect.stringContaining('from "events_short_ids"')]);
});
