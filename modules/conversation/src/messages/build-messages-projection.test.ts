import { expect, test } from 'bun:test';
import type { EventLog } from '@heynixie/events';
import {
  EVENTS_OWNER,
  buildOwnedProjections,
  openEventLog,
  openLocalKeyRing,
} from '@heynixie/events';
import { seedStaleProjections } from '@heynixie/events/test-utils';
import type { WriteTransaction } from '@heynixie/storage';
import { buildOwner } from '@heynixie/storage';
import { createTestStore } from '@heynixie/storage/test-utils';
import { defineConversationKit } from '../define-conversation-kit.ts';
import type { ConversationTables } from '../types.ts';
import { buildMessagesProjection } from './build-messages-projection.ts';
import { CONVERSATION_MIGRATIONS } from './conversation-migrations.ts';

async function setupTest() {
  const owner = buildOwner<ConversationTables>('conversation', CONVERSATION_MIGRATIONS);

  const store = await createTestStore([EVENTS_OWNER, owner]);

  const projection = buildMessagesProjection(defineConversationKit());
  const rootKey = crypto.getRandomValues(new Uint8Array(32));

  const log: EventLog = openEventLog({
    keyRing: openLocalKeyRing(rootKey),
    ids: { uuid: () => crypto.randomUUID() },
    projections: [buildOwnedProjections(owner, [projection])],
    inMemory: [],
  });

  await store.withWriteTransaction((tx) => log.bindKeyRing(tx));

  return {
    store,
    write: <T>(work: (tx: WriteTransaction, eventLog: EventLog) => Promise<T>) =>
      store.withWriteTransaction((tx) => work(tx, log)),
    sync: () => store.withWriteTransaction((tx) => log.syncProjections(tx)),
    readTables: () =>
      store.withReadTransaction(async (tx) => {
        const db = owner.toTables(tx);

        return {
          messages: await db
            .selectFrom('conversation_messages')
            .selectAll()
            .orderBy('seq')
            .execute(),
          sources: await db.selectFrom('conversation_sources').selectAll().execute(),
          deliveries: await db.selectFrom('conversation_deliveries').selectAll().execute(),
          posts: await db.selectFrom('conversation_posts').selectAll().execute(),
        };
      }),
  };
}

test('it writes a posted message with its author and time, and a keyed post, and no words', async () => {
  const ctx = await setupTest();

  await ctx.write((tx, log) =>
    log.append(tx, {
      eventID: 'e-1',
      atMs: 1000,
      actorID: 'owner-1',
      kind: 'conversation.posted',
      subject: { type: 'conversation.message', id: 'm-1' },
      shortID: 'mpk12',
      clear: { keyDigest: 'k-1' },
      payload: { text: 'Pick up the parcel' },
    }),
  );

  const tables = await ctx.readTables();

  expect(tables).toStrictEqual({
    messages: [
      {
        message_id: 'm-1',
        event_id: 'e-1',
        seq: expect.any(Number),
        at_ms: 1000,
        author_kind: 'actor',
        author: 'owner-1',
        short_id: 'mpk12',
        forgotten: 0,
      },
    ],
    sources: [],
    deliveries: [],
    posts: [{ actor_id: 'owner-1', key_digest: 'k-1', message_id: 'm-1' }],
  });
});

test('it writes a received message with its sender, receipt and copied source', async () => {
  const ctx = await setupTest();

  await ctx.write((tx, log) =>
    log.append(tx, {
      eventID: 'e-2',
      atMs: 2000,
      actorID: 'system',
      kind: 'conversation.received',
      subject: { type: 'conversation.message', id: 'm-2' },
      clear: { sender: 'bell', keyDigest: 'k-2' },
      payload: { text: 'Someone is at the door' },
      references: [{ role: 'copies', target: { type: 'bell.ring', id: 'r-1' } }],
    }),
  );

  const tables = await ctx.readTables();

  expect(tables).toStrictEqual({
    messages: [
      {
        message_id: 'm-2',
        event_id: 'e-2',
        seq: expect.any(Number),
        at_ms: 2000,
        author_kind: 'sender',
        author: 'bell',
        short_id: null,
        forgotten: 0,
      },
    ],
    sources: [{ message_id: 'm-2', source_type: 'bell.ring', source_id: 'r-1' }],
    deliveries: [{ sender: 'bell', key_digest: 'k-2', message_id: 'm-2' }],
    posts: [],
  });
});

test('it keeps forgotten placeholders, first receipts and sources the same after a rebuild', async () => {
  const ctx = await setupTest();

  await ctx.write(async (tx, log) => {
    await log.append(tx, {
      eventID: 'e-3',
      atMs: 3000,
      actorID: 'owner-1',
      kind: 'conversation.posted',
      subject: { type: 'conversation.message', id: 'm-3' },
      clear: { keyDigest: 'k-3' },
      payload: { text: 'Water the ferns' },
    });

    await log.append(tx, {
      eventID: 'e-4',
      atMs: 4000,
      actorID: 'system',
      kind: 'conversation.received',
      subject: { type: 'conversation.message', id: 'm-4' },
      clear: { sender: 'bell', keyDigest: 'k-4' },
      payload: { text: 'The ferns look dry' },
      references: [{ role: 'copies', target: { type: 'bell.ring', id: 'r-2' } }],
    });

    await log.erase(
      tx,
      { subject: { type: 'conversation.message', id: 'm-3' } },
      {
        actorID: 'owner-1',
        atMs: 5000,
      },
    );

    await log.erase(
      tx,
      { subject: { type: 'conversation.message', id: 'm-4' } },
      {
        actorID: 'owner-1',
        atMs: 5000,
      },
    );
  });

  const before = await ctx.readTables();

  await seedStaleProjections(ctx.store);

  await ctx.sync();

  const tables = await ctx.readTables();

  expect(tables).toStrictEqual(before);
});

test('it marks a message forgotten once the source it copies is erased', async () => {
  const ctx = await setupTest();

  await ctx.write((tx, log) =>
    log.append(tx, {
      eventID: 'e-5',
      atMs: 5000,
      actorID: 'system',
      kind: 'conversation.received',
      subject: { type: 'conversation.message', id: 'm-5' },
      clear: { sender: 'bell', keyDigest: 'k-5' },
      payload: { text: 'A parcel came' },
      references: [{ role: 'copies', target: { type: 'bell.ring', id: 'r-3' } }],
    }),
  );

  await ctx.write((tx, log) =>
    log.erase(
      tx,
      { subject: { type: 'bell.ring', id: 'r-3' } },
      { actorID: 'owner-1', atMs: 6000 },
    ),
  );

  const tables = await ctx.readTables();

  expect(tables.messages[0]?.forgotten).toBe(1);
});

test('it writes no row for an imported context', async () => {
  const ctx = await setupTest();

  await ctx.write((tx, log) =>
    log.append(tx, {
      eventID: 'e-6',
      atMs: 6000,
      actorID: 'system',
      kind: 'conversation.context-imported',
      subject: { type: 'conversation.context', id: 'c-1' },
      payload: {},
    }),
  );

  const tables = await ctx.readTables();

  expect(tables).toStrictEqual({
    messages: [],
    sources: [],
    deliveries: [],
    posts: [],
  });
});
