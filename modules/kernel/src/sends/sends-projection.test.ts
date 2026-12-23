import { expect, test } from 'bun:test';
import {
  EVENTS_OWNER,
  buildOwnedProjections,
  openEventLog,
  openLocalKeyRing,
} from '@heynixie/events';
import type { AppendDraft, JsonObject } from '@heynixie/events';
import { buildOwner } from '@heynixie/storage';
import { createTestStore } from '@heynixie/storage/test-utils';
import { KERNEL_MIGRATIONS } from '../schema/kernel-migrations.ts';
import type { KernelTables } from '../schema/kernel-tables.ts';
import { createProjectionStore } from '../test-utils/create-projection-store.ts';
import { sendsProjection } from './sends-projection.ts';

interface SendDraft extends Omit<AppendDraft, 'eventID' | 'actorID' | 'subject' | 'payload'> {
  readonly payload?: JsonObject;
}

async function setupTest() {
  const kernelOwner = buildOwner<KernelTables>('kernel', KERNEL_MIGRATIONS);
  const rootKey = crypto.getRandomValues(new Uint8Array(32));

  const openLog = (projection: typeof sendsProjection) =>
    openEventLog({
      keyRing: openLocalKeyRing(rootKey),
      ids: { uuid: () => crypto.randomUUID() },
      projections: [buildOwnedProjections(kernelOwner, [projection])],
      inMemory: [],
    });

  const store = await createTestStore([EVENTS_OWNER, kernelOwner]);

  const log = openLog(sendsProjection);

  await store.withWriteTransaction((tx) => log.bindKeyRing(tx));

  // A store as it was before the migration, whose sends an older version of the projection read.
  const openOlderStore = async () => {
    const added = KERNEL_MIGRATIONS.findIndex((migration) => migration.name === 'add-send-ends');

    const olderStore = await createTestStore([
      EVENTS_OWNER,
      { name: 'kernel', migrations: KERNEL_MIGRATIONS.slice(0, added) },
    ]);

    const older = openLog({
      ...sendsProjection,
      version: sendsProjection.version - 1,
      reset: () => Promise.resolve(),
      apply: () => Promise.resolve(),
    });

    await olderStore.withWriteTransaction(async (tx) => {
      await older.bindKeyRing(tx);
      await older.syncProjections(tx);
    });

    return {
      append: (sendID: string, draft: SendDraft) =>
        olderStore.withWriteTransaction((tx) =>
          older.append(tx, {
            eventID: crypto.randomUUID(),
            actorID: 'kernel',
            subject: { type: 'kernel.send', id: sendID },
            payload: {},
            ...draft,
          }),
        ),
      upgrade: async () => {
        await olderStore.runMigrations([EVENTS_OWNER, kernelOwner], 0);
        await olderStore.withWriteTransaction((tx) => openLog(sendsProjection).syncProjections(tx));
      },
      readSends: () =>
        olderStore.withReadTransaction((tx) =>
          kernelOwner
            .toTables(tx)
            .selectFrom('kernel_sends')
            .select(['send_id', 'state', 'attempts', 'may_have_gone', 'when_unknown', 'brought_by'])
            .orderBy('send_id')
            .execute(),
        ),
    };
  };

  return {
    openOlderStore,
    appendSendEvent: (sendID: string, draft: SendDraft) =>
      store.withWriteTransaction((tx) =>
        log.append(tx, {
          eventID: crypto.randomUUID(),
          actorID: 'kernel',
          subject: { type: 'kernel.send', id: sendID },
          payload: {},
          ...draft,
        }),
      ),
    eraseEvent: (eventID: string) =>
      store.withWriteTransaction((tx) =>
        log.erase(tx, { eventID }, { actorID: 'owner-1', atMs: 9000 }),
      ),
    readSend: (sendID: string) =>
      store.withReadTransaction((tx) =>
        kernelOwner
          .toTables(tx)
          .selectFrom('kernel_sends')
          .selectAll()
          .where('send_id', '=', sendID)
          .executeTakeFirst(),
      ),
  };
}

test('it queues a send that an older nixie committed, due then, which asks when nobody can settle it', async () => {
  const ctx = await setupTest();

  const queued = await ctx.appendSendEvent('s-1', {
    kind: 'kernel.send-queued',
    atMs: 1000,
    clear: {
      actionID: 'a-1',
      operation: 'garden.water',
      askedAtMs: 400,
      approvedAtMs: 700,
      retry: { kind: 'with-key', windowMs: 60_000 },
    },
    payload: { intent: { bed: 'north' } },
  });

  const send = await ctx.readSend('s-1');

  expect(send).toStrictEqual({
    send_id: 's-1',
    action_id: 'a-1',
    operation: 'garden.water',
    state: 'queued',
    queued_at_ms: 1000,
    attempts: 0,
    asked_count: 0,
    unknown_streak: 0,
    key_first_attempt_at_ms: null,
    last_attempt_at_ms: null,
    asked_at_ms: 400,
    next_attempt_at_ms: 1000,
    answered_at_ms: 700,
    held_by: null,
    owner_retry_at_ms: null,
    committed_event_id: queued.eventID,
    outcome_event_id: null,
    given_event_id: null,
    asked_midway_at_ms: null,
    uses: null,
    retry: '{"kind":"with-key","windowMs":60000}',
    may_have_gone: 0,
    send_key: null,
    refused_keys: 0,
    is_restored: 0,
    when_unknown: 'ask',
    brought_by: null,
    failed_looks: 0,
    unknown_reason: null,
    found_digest: null,
    last_seq: queued.seq,
  });
});

test('it starts a new key, with a window of its own, after a plain refusal', async () => {
  const ctx = await setupTest();

  await ctx.appendSendEvent('s-1', {
    kind: 'kernel.send-queued',
    atMs: 1000,
    clear: { actionID: 'a-1', operation: 'garden.water', askedAtMs: null, approvedAtMs: null },
    payload: { intent: { bed: 'north' } },
  });

  await ctx.appendSendEvent('s-1', {
    kind: 'kernel.send-attempt-started',
    atMs: 1000,
    clear: { attempt: 1, key: 's-1' },
  });

  await ctx.appendSendEvent('s-1', {
    kind: 'kernel.send-retry-scheduled',
    atMs: 1200,
    clear: { nextAtMs: 31_000, isRefusal: true },
  });

  await ctx.appendSendEvent('s-1', {
    kind: 'kernel.send-attempt-started',
    atMs: 31_000,
    clear: { attempt: 2, key: 's-1' },
  });

  const send = await ctx.readSend('s-1');

  expect(send).toMatchObject({
    state: 'attempting',
    attempts: 2,
    refused_keys: 1,
    key_first_attempt_at_ms: 31_000,
    last_attempt_at_ms: 31_000,
    next_attempt_at_ms: null,
  });
});

test('it holds a send for an attempt question, then queues it once the owner approves', async () => {
  const ctx = await setupTest();

  await ctx.appendSendEvent('s-1', {
    kind: 'kernel.send-queued',
    atMs: 1000,
    clear: { actionID: 'a-1', operation: 'garden.water', askedAtMs: null, approvedAtMs: null },
    payload: { intent: { bed: 'north' } },
  });

  await ctx.appendSendEvent('s-1', {
    kind: 'kernel.send-held',
    atMs: 1000,
    clear: { attempt: 1, isRefusal: false },
  });

  await ctx.appendSendEvent('s-1', {
    kind: 'kernel.send-answered',
    atMs: 5000,
    clear: { choice: 'approve', hasGiven: false },
  });

  const send = await ctx.readSend('s-1');

  expect(send).toMatchObject({
    state: 'queued',
    asked_at_ms: 1000,
    answered_at_ms: 5000,
    held_by: 'ruling',
    next_attempt_at_ms: 5000,
    given_event_id: null,
  });
});

test('it counts an attempt that asked the user apart, and keeps the event that holds the answer', async () => {
  const ctx = await setupTest();

  await ctx.appendSendEvent('s-1', {
    kind: 'kernel.send-queued',
    atMs: 1000,
    clear: { actionID: 'a-1', operation: 'garden.water', askedAtMs: null, approvedAtMs: null },
    payload: { intent: { bed: 'north' } },
  });

  await ctx.appendSendEvent('s-1', {
    kind: 'kernel.send-attempt-started',
    atMs: 1000,
    clear: { attempt: 1, key: 'a-1.0' },
  });

  await ctx.appendSendEvent('s-1', {
    kind: 'kernel.send-held',
    atMs: 2000,
    clear: { attempt: 1, isRefusal: true },
  });

  const answered = await ctx.appendSendEvent('s-1', {
    kind: 'kernel.send-answered',
    atMs: 5000,
    clear: { choice: 'approve', hasGiven: true },
    payload: { given: { depth: '20' } },
  });

  const send = await ctx.readSend('s-1');

  expect(send).toMatchObject({
    state: 'queued',
    attempts: 1,
    asked_count: 1,
    may_have_gone: 0,
    send_key: 'a-1.0',
    asked_at_ms: null,
    answered_at_ms: null,
    held_by: 'attempt',
    given_event_id: answered.eventID,
  });
});

test("it keeps what the user filled in for an attempt when they later approve the rules' question", async () => {
  const ctx = await setupTest();

  await ctx.appendSendEvent('s-1', {
    kind: 'kernel.send-queued',
    atMs: 1000,
    clear: { actionID: 'a-1', operation: 'garden.water', askedAtMs: null, approvedAtMs: null },
    payload: { intent: { bed: 'north' } },
  });

  await ctx.appendSendEvent('s-1', {
    kind: 'kernel.send-held',
    atMs: 2000,
    clear: { attempt: 1, isRefusal: true },
  });

  const given = await ctx.appendSendEvent('s-1', {
    kind: 'kernel.send-answered',
    atMs: 3000,
    clear: { choice: 'approve', hasGiven: true },
    payload: { given: { depth: '20' } },
  });

  await ctx.appendSendEvent('s-1', {
    kind: 'kernel.send-held',
    atMs: 4000,
    clear: { attempt: 2, isRefusal: false },
  });

  await ctx.appendSendEvent('s-1', {
    kind: 'kernel.send-answered',
    atMs: 5000,
    clear: { choice: 'approve', hasGiven: true },
    payload: { given: {} },
  });

  const send = await ctx.readSend('s-1');

  expect(send).toMatchObject({
    state: 'queued',
    asked_at_ms: 4000,
    answered_at_ms: 5000,
    held_by: 'ruling',
    given_event_id: given.eventID,
  });
});

test('it leaves an unknown send with no due time for the owner to settle', async () => {
  const ctx = await setupTest();

  await ctx.appendSendEvent('s-1', {
    kind: 'kernel.send-queued',
    atMs: 1000,
    clear: { actionID: 'a-1', operation: 'garden.water', askedAtMs: null, approvedAtMs: null },
    payload: { intent: { bed: 'north' } },
  });

  await ctx.appendSendEvent('s-1', {
    kind: 'kernel.send-attempt-started',
    atMs: 1000,
    clear: { attempt: 1, key: 's-1' },
  });

  await ctx.appendSendEvent('s-1', {
    kind: 'kernel.send-unknown',
    atMs: 2000,
    clear: { attempts: 1, streak: 1, probeAtMs: null, reason: 'no-retry' },
  });

  const send = await ctx.readSend('s-1');

  expect(send).toMatchObject({
    state: 'unknown',
    unknown_streak: 1,
    next_attempt_at_ms: null,
  });
});

test('it records when the owner chose to send an unknown send again', async () => {
  const ctx = await setupTest();

  await ctx.appendSendEvent('s-1', {
    kind: 'kernel.send-queued',
    atMs: 1000,
    clear: { actionID: 'a-1', operation: 'garden.water', askedAtMs: null, approvedAtMs: null },
    payload: { intent: { bed: 'north' } },
  });

  await ctx.appendSendEvent('s-1', {
    kind: 'kernel.send-attempt-started',
    atMs: 1000,
    clear: { attempt: 1, key: 's-1' },
  });

  await ctx.appendSendEvent('s-1', {
    kind: 'kernel.send-unknown',
    atMs: 2000,
    clear: { attempts: 1, streak: 1, probeAtMs: null, reason: 'key-expired' },
  });

  await ctx.appendSendEvent('s-1', {
    kind: 'kernel.send-answered',
    atMs: 90_000,
    clear: { choice: 'retry', hasGiven: false },
  });

  const send = await ctx.readSend('s-1');

  expect(send).toMatchObject({
    state: 'queued',
    unknown_streak: 0,
    next_attempt_at_ms: 90_000,
    owner_retry_at_ms: 90_000,
  });
});

test('it ends a send with the event that records its outcome', async () => {
  const ctx = await setupTest();

  await ctx.appendSendEvent('s-1', {
    kind: 'kernel.send-queued',
    atMs: 1000,
    clear: { actionID: 'a-1', operation: 'garden.water', askedAtMs: null, approvedAtMs: null },
    payload: { intent: { bed: 'north' } },
  });

  const outcome = await ctx.appendSendEvent('s-1', {
    kind: 'kernel.send-outcome',
    atMs: 2000,
    clear: { kind: 'abandoned', by: 'stop', confirmedBy: null },
  });

  const send = await ctx.readSend('s-1');

  expect(send).toMatchObject({
    state: 'abandoned',
    next_attempt_at_ms: null,
    outcome_event_id: outcome.eventID,
  });
});

test('it ends a send from an outcome event that an older kernel wrote with its reason in clear', async () => {
  const ctx = await setupTest();

  await ctx.appendSendEvent('s-1', {
    kind: 'kernel.send-queued',
    atMs: 1000,
    clear: { actionID: 'a-1', operation: 'garden.water', askedAtMs: null, approvedAtMs: null },
    payload: { intent: { bed: 'north' } },
  });

  await ctx.appendSendEvent('s-1', {
    kind: 'kernel.send-outcome',
    atMs: 2000,
    clear: { kind: 'failed', reason: 'the bed is flooded', by: null, confirmedBy: null },
  });

  const send = await ctx.readSend('s-1');

  expect(send?.state).toBe('failed');
});

test('it keeps a send as it was when its intent is erased', async () => {
  const ctx = await setupTest();

  const queued = await ctx.appendSendEvent('s-1', {
    kind: 'kernel.send-queued',
    atMs: 1000,
    clear: { actionID: 'a-1', operation: 'garden.water', askedAtMs: null, approvedAtMs: null },
    payload: { intent: { bed: 'north' } },
  });

  await ctx.eraseEvent(queued.eventID);

  const send = await ctx.readSend('s-1');

  expect(send).toMatchObject({ state: 'queued', next_attempt_at_ms: 1000 });
});

test('it keeps each send of a store from before the kernel kept what becomes of one, when the store opens', async () => {
  const ctx = await setupTest();
  const older = await ctx.openOlderStore();

  const queued = {
    kind: 'kernel.send-queued',
    atMs: 1000,
    clear: {
      actionID: 'a-1',
      operation: 'garden.water',
      askedAtMs: 400,
      approvedAtMs: null,
      retry: { kind: 'never' },
    },
    payload: { intent: { bed: 'north' } },
  };

  const started = {
    kind: 'kernel.send-attempt-started',
    atMs: 2000,
    clear: { attempt: 1, key: 'a-1.0' },
  };

  await older.append('s-1', queued);
  await older.append('s-2', queued);
  await older.append('s-2', started);
  await older.append('s-3', queued);
  await older.append('s-3', started);

  await older.append('s-3', {
    kind: 'kernel.send-unknown',
    atMs: 3000,
    clear: { attempts: 1, streak: 1, probeAtMs: null, reason: 'no-retry' },
  });

  await older.upgrade();

  const sends = await older.readSends();

  const kept = { when_unknown: 'ask', brought_by: null } as const;

  expect(sends).toStrictEqual([
    { send_id: 's-1', state: 'queued', attempts: 0, may_have_gone: 0, ...kept },
    { send_id: 's-2', state: 'attempting', attempts: 1, may_have_gone: 0, ...kept },
    { send_id: 's-3', state: 'unknown', attempts: 1, may_have_gone: 1, ...kept },
  ]);
});

test('it looks at a send first that an older nixie queued on your answer to a question asked midway', async () => {
  const ctx = await setupTest();

  await ctx.appendSendEvent('s-1', {
    kind: 'kernel.send-queued',
    atMs: 1000,
    clear: { actionID: 'a-1', operation: 'garden.water', askedAtMs: null, approvedAtMs: null },
    payload: { intent: { bed: 'north' } },
  });

  await ctx.appendSendEvent('s-1', {
    kind: 'kernel.send-attempt-started',
    atMs: 1000,
    clear: { attempt: 1, key: 'a-1.0' },
  });

  await ctx.appendSendEvent('s-1', {
    kind: 'kernel.send-held',
    atMs: 2000,
    clear: { attempt: 1, isRefusal: true, mayHaveChanged: true },
  });

  await ctx.appendSendEvent('s-1', {
    kind: 'kernel.send-answered',
    atMs: 5000,
    clear: { choice: 'approve', hasGiven: false },
  });

  const send = await ctx.readSend('s-1');

  expect(send).toMatchObject({
    state: 'unknown',
    next_attempt_at_ms: 62_000,
    asked_midway_at_ms: 2000,
    may_have_gone: 1,
  });
});

test('it rebuilds the same send row after a queued send is forgotten', async () => {
  const kernelOwner = buildOwner<KernelTables>('kernel', KERNEL_MIGRATIONS);

  const store = await createProjectionStore({
    owner: kernelOwner,
    projection: sendsProjection,
    readRows: (db) => db.selectFrom('kernel_sends').selectAll().execute(),
  });

  const subject = { type: 'kernel.send', id: 's-1' };

  await store.append(
    {
      kind: 'kernel.send-queued',
      subject,
      clear: { actionID: 'a-1', operation: 'garden.water', askedAtMs: null, approvedAtMs: null },
      payload: { intent: { bed: 'north' } },
    },
    1000,
  );

  await store.append(
    { kind: 'kernel.send-attempt-started', subject, clear: { attempt: 1, key: 'k-1' } },
    2000,
  );

  await store.append(
    {
      kind: 'kernel.send-held',
      subject,
      clear: { attempt: 1, isRefusal: true },
      payload: { sentence: 'Which bed?' },
    },
    3000,
  );

  const before = await store.readLiveAndRebuilt();

  await store.erase({ subject });

  const after = await store.readLiveAndRebuilt();

  expect(after).toStrictEqual({ live: before.live, rebuilt: before.live });
  expect(after.live).toMatchObject([{ send_id: 's-1', attempts: 1, asked_count: 1 }]);
});
