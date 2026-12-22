import { expect, test } from 'bun:test';
import type { ReadTransaction, WriteTransaction } from '@heynixie/storage';
import { createTestStore } from '@heynixie/storage/test-utils';
import { openLocalKeyRing } from '../crypto/open-local-key-ring.ts';
import { EVENTS_OWNER } from '../log/events-owner.ts';
import { openEventLog } from '../open-event-log.ts';
import { buildOwnedProjections } from '../projections/build-owned-projections.ts';
import { NOTES_OWNER, buildNotesProjection } from '../test-utils/build-notes-projection.ts';
import { seedDamagedDerived } from '../test-utils/index.ts';
import type { EventsTables } from '../types.ts';

async function setupTest() {
  const otherRootKey = crypto.getRandomValues(new Uint8Array(32));
  const rootKey = crypto.getRandomValues(new Uint8Array(32));
  const ids = { uuid: () => crypto.randomUUID() };

  const store = await createTestStore([EVENTS_OWNER, NOTES_OWNER]);

  const projections = [buildOwnedProjections(NOTES_OWNER, [buildNotesProjection('1')])];
  const log = openEventLog({ keyRing: openLocalKeyRing(rootKey), ids, projections, inMemory: [] });

  await store.withWriteTransaction((tx) => log.bindKeyRing(tx));

  return {
    store,
    log,
    derived: log.derived,
    otherDerived: openEventLog({
      keyRing: openLocalKeyRing(otherRootKey),
      ids,
      projections,
      inMemory: [],
    }).derived,
    write: <T>(work: (tx: WriteTransaction) => Promise<T>) => store.withWriteTransaction(work),
    read: <T>(work: (tx: ReadTransaction) => Promise<T>) => store.withReadTransaction(work),
    appendNote: (eventID: string) =>
      store.withWriteTransaction((tx) =>
        log.append(tx, {
          eventID,
          atMs: 1,
          actorID: 'actor-a',
          kind: 'notes.written',
          subject: { type: 'notes.note', id: eventID },
          payload: { text: 'source text' },
        }),
      ),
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

test('it stores derived bytes for an event and reads them back with their producer', async () => {
  const ctx = await setupTest();

  await ctx.appendNote('e-1');

  const stored = await ctx.write((tx) =>
    ctx.derived.put(tx, {
      eventID: 'e-1',
      name: 'vector',
      producer: 'encoder-a@1',
      bytes: new Uint8Array([1, 2, 3]),
    }),
  );

  expect({
    stored,
    read: await ctx.read((tx) => ctx.derived.read(tx, 'e-1', 'vector')),
  }).toStrictEqual({
    stored: 'stored',
    read: { kind: 'present', producer: 'encoder-a@1', bytes: new Uint8Array([1, 2, 3]) },
  });
});

test('it replaces derived bytes stored under the same name', async () => {
  const ctx = await setupTest();

  await ctx.appendNote('e-1');

  await ctx.write(async (tx) => {
    await ctx.derived.put(tx, {
      eventID: 'e-1',
      name: 'vector',
      producer: 'encoder-a@1',
      bytes: new Uint8Array([1]),
    });

    await ctx.derived.put(tx, {
      eventID: 'e-1',
      name: 'vector',
      producer: 'encoder-b@2',
      bytes: new Uint8Array([2]),
    });
  });

  const read = await ctx.read((tx) => ctx.derived.read(tx, 'e-1', 'vector'));

  expect(read).toStrictEqual({
    kind: 'present',
    producer: 'encoder-b@2',
    bytes: new Uint8Array([2]),
  });
});

test('it stores nothing for a source event that is not in the log', async () => {
  const ctx = await setupTest();

  const stored = await ctx.write((tx) =>
    ctx.derived.put(tx, {
      eventID: 'e-missing',
      name: 'vector',
      producer: 'encoder-a@1',
      bytes: new Uint8Array([1]),
    }),
  );

  expect({
    stored,
    read: await ctx.read((tx) => ctx.derived.read(tx, 'e-missing', 'vector')),
  }).toStrictEqual({ stored: 'source-missing', read: { kind: 'missing' } });
});

test('it stores nothing for an erased source event', async () => {
  const ctx = await setupTest();

  await ctx.appendNote('e-1');
  await ctx.write((tx) => ctx.log.erase(tx, { eventID: 'e-1' }, { actorID: 'actor-a', atMs: 2 }));

  const stored = await ctx.write((tx) =>
    ctx.derived.put(tx, {
      eventID: 'e-1',
      name: 'vector',
      producer: 'encoder-a@1',
      bytes: new Uint8Array([1]),
    }),
  );

  expect({
    stored,
    read: await ctx.read((tx) => ctx.derived.read(tx, 'e-1', 'vector')),
  }).toStrictEqual({ stored: 'source-erased', read: { kind: 'missing' } });
});

test('it reads a name nothing was stored under as missing', async () => {
  const ctx = await setupTest();

  await ctx.appendNote('e-1');

  const read = await ctx.read((tx) => ctx.derived.read(tx, 'e-1', 'vector'));

  expect(read).toStrictEqual({
    kind: 'missing',
  });
});

test("it erases derived bytes with their source event, leaving no sealed or plain copy in the log's rows", async () => {
  const ctx = await setupTest();

  await ctx.appendNote('e-1');

  await ctx.write((tx) =>
    ctx.derived.put(tx, {
      eventID: 'e-1',
      name: 'summary',
      producer: 'summariser@1',
      bytes: new TextEncoder().encode('derived-marker-text'),
    }),
  );

  const row = await ctx.read((tx) =>
    EVENTS_OWNER.toTables(tx)
      .selectFrom('events_derived')
      .select('content')
      .executeTakeFirstOrThrow(),
  );

  await ctx.write((tx) => ctx.log.erase(tx, { eventID: 'e-1' }, { actorID: 'actor-a', atMs: 2 }));

  const bytes = await ctx.readRowBytes();

  expect({
    read: await ctx.read((tx) => ctx.derived.read(tx, 'e-1', 'summary')),
    sealed: bytes.includes(Buffer.from(row.content)),
    plain: bytes.includes('derived-marker-text'),
  }).toStrictEqual({ read: { kind: 'missing' }, sealed: false, plain: false });
});

test("it keeps derived bytes sealed in the log's rows", async () => {
  const ctx = await setupTest();

  await ctx.appendNote('e-1');

  await ctx.write((tx) =>
    ctx.derived.put(tx, {
      eventID: 'e-1',
      name: 'summary',
      producer: 'summariser@1',
      bytes: new TextEncoder().encode('derived-marker-text'),
    }),
  );

  const bytes = await ctx.readRowBytes();

  expect(bytes.includes('derived-marker-text')).toBe(false);
});

test('it reads damaged derived bytes as unreadable, so the caller derives them again', async () => {
  const ctx = await setupTest();

  await ctx.appendNote('e-1');

  await ctx.write((tx) =>
    ctx.derived.put(tx, {
      eventID: 'e-1',
      name: 'vector',
      producer: 'encoder-a@1',
      bytes: new Uint8Array([1, 2, 3]),
    }),
  );

  await seedDamagedDerived(ctx.store, 'e-1', 'vector');

  const read = await ctx.read((tx) => ctx.derived.read(tx, 'e-1', 'vector'));

  expect(read).toStrictEqual({
    kind: 'unreadable',
  });
});

test('it reads derived bytes as unreadable under a key ring the log was not bound to', async () => {
  const ctx = await setupTest();

  await ctx.appendNote('e-1');

  await ctx.write((tx) =>
    ctx.derived.put(tx, {
      eventID: 'e-1',
      name: 'vector',
      producer: 'encoder-a@1',
      bytes: new Uint8Array([1]),
    }),
  );

  const read = await ctx.read((tx) => ctx.otherDerived.read(tx, 'e-1', 'vector'));

  expect(read).toStrictEqual({
    kind: 'unreadable',
  });
});

test('it refuses to store derived bytes under a key ring the log was not bound to', async () => {
  const ctx = await setupTest();

  await ctx.appendNote('e-1');

  await expect(
    ctx.write((tx) =>
      ctx.otherDerived.put(tx, {
        eventID: 'e-1',
        name: 'vector',
        producer: 'encoder-a@1',
        bytes: new Uint8Array([1]),
      }),
    ),
  ).rejects.toThrow(
    'cannot store derived vector: the key ring is not the one this log was bound to',
  );
});

test('it keeps no derived bytes from a transaction that rolled back', async () => {
  const ctx = await setupTest();

  await ctx.appendNote('e-1');

  const attempt = ctx.write(async (tx) => {
    await ctx.derived.put(tx, {
      eventID: 'e-1',
      name: 'vector',
      producer: 'encoder-a@1',
      bytes: new Uint8Array([1]),
    });

    throw new Error('the indexer failed after storing');
  });

  await attempt.catch(() => {});

  const read = await ctx.read((tx) => ctx.derived.read(tx, 'e-1', 'vector'));

  expect(read).toStrictEqual({
    kind: 'missing',
  });
});
