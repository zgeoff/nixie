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
import { sendsProjection } from './sends-projection.ts';

interface SendDraft extends Omit<AppendDraft, 'eventID' | 'actorID' | 'subject' | 'payload'> {
  readonly payload?: JsonObject;
}

async function setupTest() {
  const kernelOwner = buildOwner<KernelTables>('kernel', KERNEL_MIGRATIONS);
  const rootKey = crypto.getRandomValues(new Uint8Array(32));

  const store = await createTestStore([EVENTS_OWNER, kernelOwner]);

  const log = openEventLog({
    keyRing: openLocalKeyRing(rootKey),
    ids: { uuid: () => crypto.randomUUID() },
    projections: [buildOwnedProjections(kernelOwner, [sendsProjection])],
    inMemory: [],
  });

  await store.withWriteTransaction((tx) => log.bindKeyRing(tx));

  return {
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

test('it queues a send, due when its intent was committed', async () => {
  const ctx = await setupTest();

  const queued = await ctx.appendSendEvent('s-1', {
    kind: 'kernel.send-queued',
    atMs: 1000,
    clear: { actionID: 'a-1', operation: 'garden.water', askedAtMs: 400, approvedAtMs: 700 },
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
    refused_count: 0,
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
  });
});

test('it keeps the key window from the first attempt after a refusal', async () => {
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
    refused_count: 1,
    key_first_attempt_at_ms: 1000,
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
    refused_count: 1,
    asked_count: 1,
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

test.each([
  { reason: 'refusals-exhausted', refusedCount: 1 },
  { reason: 'retries-exhausted', refusedCount: 0 },
])('it counts $refusedCount refusals for a send that asks the owner for $reason', async (row) => {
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
    clear: { attempts: 1, streak: 0, probeAtMs: null, reason: row.reason },
  });

  const send = await ctx.readSend('s-1');

  expect(send).toMatchObject({
    state: 'unknown',
    attempts: 1,
    refused_count: row.refusedCount,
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
