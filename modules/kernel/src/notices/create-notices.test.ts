import { expect, test } from 'bun:test';
import { createQuestionsTestKernel } from '../questions/test-utils/create-questions-test-kernel.ts';

async function setupTest() {
  const kernel = await createQuestionsTestKernel(1_000_000);

  return {
    kernel,
    seed: {
      action: (text: string) =>
        kernel.write((ktx) =>
          kernel.actions.insert(ktx, {
            operation: 'reminders.set',
            actor: { id: 'assistant', label: 'Assistant' },
            cause: [{ type: 'agent.thread', id: 'thread-1' }],
            input: { text },
          }),
        ),
    },
    notifyLate: (actionID: Parameters<typeof kernel.notices.notifyLate>[1]) =>
      kernel.write((ktx) => kernel.notices.notifyLate(ktx, actionID)),
    deliverDue: () => kernel.write((ktx) => kernel.notices.deliverDue(ktx, kernel.clock.nowMs)),
    readNotices: async () => {
      const tables = await kernel.readTables();

      return tables.notices;
    },
    readWaitReasons: async () => {
      const events = await kernel.readEvents();

      const waits = events.filter((event) => event.kind === 'kernel.notice-waiting');

      return Promise.all(waits.map((event) => kernel.readPayload(event.eventID)));
    },
  };
}

test('#notifyLate keeps one pending notice per action', async () => {
  const ctx = await setupTest();
  const actionID = await ctx.seed.action('a');

  await ctx.notifyLate(actionID);
  await ctx.notifyLate(actionID);

  const notices = await ctx.readNotices();

  expect(notices).toMatchObject([{ action_id: actionID, state: 'pending', attempts: 0 }]);
});

test('#deliverDue holds a notice back for a caller that may still take it', async () => {
  const ctx = await setupTest();
  const actionID = await ctx.seed.action('a');

  await ctx.kernel.write((ktx) => ctx.kernel.notices.notifyLate(ktx, actionID, 5000));

  const early = await ctx.deliverDue();

  ctx.kernel.clock.nowMs += 5000;

  const due = await ctx.deliverDue();

  expect([early, due]).toStrictEqual([0, 1]);
});

test('#take ends the pending notice, so nothing is delivered', async () => {
  const ctx = await setupTest();
  const actionID = await ctx.seed.action('a');

  await ctx.notifyLate(actionID);
  await ctx.kernel.write((ktx) => ctx.kernel.notices.take(ktx, actionID));

  const delivered = await ctx.deliverDue();

  expect(delivered).toBe(0);
});

test('#deliverDue delivers the action result as it stands at delivery, once', async () => {
  const ctx = await setupTest();
  const actionID = await ctx.seed.action('a');

  await ctx.kernel.actions.setResult(actionID, { kind: 'expired', actionID, source: 'policy' });
  await ctx.notifyLate(actionID);
  await ctx.kernel.actions.setResult(actionID, { kind: 'rejected', actionID, byActorID: 'owner' });

  const counts = [await ctx.deliverDue(), await ctx.deliverDue()];

  expect({ counts, received: ctx.kernel.received }).toStrictEqual({
    counts: [1, 0],
    received: [
      {
        actionID,
        operation: 'reminders.set',
        once: null,
        cause: [{ type: 'agent.thread', id: 'thread-1' }],
        result: { kind: 'rejected', actionID, byActorID: 'owner' },
        hasSend: false,
      },
    ],
  });
});

test('#deliverDue keeps a notice the receiver asks to wait on, and delivers it after its next try comes', async () => {
  const ctx = await setupTest();
  const actionID = await ctx.seed.action('a');

  await ctx.kernel.actions.setResult(actionID, { kind: 'rejected', actionID, byActorID: 'owner' });
  await ctx.notifyLate(actionID);

  ctx.kernel.replies.push('wait');

  await ctx.deliverDue();

  ctx.kernel.clock.nowMs = 1_029_999;

  const early = await ctx.deliverDue();

  ctx.kernel.clock.nowMs = 1_030_000;

  const due = await ctx.deliverDue();

  expect({ early, due, received: ctx.kernel.received.length }).toStrictEqual({
    early: 0,
    due: 1,
    received: 1,
  });
});

test('#deliverDue rolls back the writes of a receiver that asks to wait', async () => {
  const ctx = await setupTest();
  const actionID = await ctx.seed.action('a');

  await ctx.kernel.actions.setResult(actionID, { kind: 'rejected', actionID, byActorID: 'owner' });
  await ctx.notifyLate(actionID);

  ctx.kernel.replies.push('wait');

  await ctx.deliverDue();

  const writes = await ctx.kernel.readReceiverWrites();

  expect(writes).toStrictEqual([]);
});

test('#deliverDue records a wait with its next try, and keeps its reason only in the sealed wait', async () => {
  const ctx = await setupTest();
  const actionID = await ctx.seed.action('a');

  await ctx.kernel.actions.setResult(actionID, { kind: 'rejected', actionID, byActorID: 'owner' });
  await ctx.notifyLate(actionID);

  ctx.kernel.replies.push('wait');

  await ctx.deliverDue();

  const notices = await ctx.readNotices();
  const reasons = await ctx.readWaitReasons();

  expect(notices).toMatchObject([
    { state: 'pending', attempts: 1, next_attempt_at_ms: 1_030_000, last_reason: null },
  ]);

  expect(reasons).toStrictEqual([{ kind: 'present', payload: { reason: 'the thread is busy' } }]);
});

test('#deliverDue rolls back the writes of a receiver that throws and tries it again later', async () => {
  const ctx = await setupTest();
  const actionID = await ctx.seed.action('a');

  await ctx.kernel.actions.setResult(actionID, { kind: 'rejected', actionID, byActorID: 'owner' });
  await ctx.notifyLate(actionID);

  ctx.kernel.replies.push('throw');

  const delivered = await ctx.deliverDue();

  expect({
    delivered,
    receiverWrites: await ctx.kernel.readReceiverWrites(),
    notices: await ctx.readNotices(),
    reasons: await ctx.readWaitReasons(),
  }).toStrictEqual({
    delivered: 0,
    receiverWrites: [],
    notices: [expect.objectContaining({ state: 'pending', attempts: 1, last_reason: null })],
    reasons: [{ kind: 'present', payload: { reason: 'the receiver broke' } }],
  });
});

test('#deliverDue delivers a notice queued before a restart', async () => {
  const ctx = await setupTest();
  const actionID = await ctx.seed.action('a');

  await ctx.kernel.actions.setResult(actionID, { kind: 'rejected', actionID, byActorID: 'owner' });
  await ctx.notifyLate(actionID);

  const restarted = ctx.kernel.restart();

  const delivered = await restarted.write((ktx) => restarted.notices.deliverDue(ktx, 1_000_000));

  expect({
    delivered,
    received: ctx.kernel.received.map((notice) => notice.actionID),
  }).toStrictEqual({ delivered: 1, received: [actionID] });
});

test('#deliverDue drops the notice of an action that is gone', async () => {
  const ctx = await setupTest();
  const actionID = await ctx.seed.action('a');

  await ctx.notifyLate(actionID);
  await ctx.kernel.actions.forget(actionID);

  const delivered = await ctx.deliverDue();

  expect({
    delivered,
    notices: await ctx.readNotices(),
    received: ctx.kernel.received,
  }).toStrictEqual({
    delivered: 0,
    notices: [expect.objectContaining({ state: 'dropped', last_reason: 'the action is gone' })],
    received: [],
  });
});

test('#notifyLate queues a new notice for an action whose last notice was delivered', async () => {
  const ctx = await setupTest();
  const actionID = await ctx.seed.action('a');

  await ctx.kernel.actions.setResult(actionID, { kind: 'rejected', actionID, byActorID: 'owner' });
  await ctx.notifyLate(actionID);
  await ctx.deliverDue();
  await ctx.notifyLate(actionID);

  const notices = await ctx.readNotices();

  expect(notices.map((notice) => notice.state).toSorted()).toStrictEqual(['delivered', 'pending']);
});
