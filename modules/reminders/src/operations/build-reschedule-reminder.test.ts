import { expect, test } from 'bun:test';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { threads } from '@heynixie/threads';
import { buildBench } from '@heynixie/threads/test-utils';
import { buildTimerBench } from '@heynixie/timers/test-utils';
import invariant from 'tiny-invariant';
import { createReminders } from '../create-reminders.ts';

async function setupTest() {
  const bench = buildBench({});
  const timing = buildTimerBench(() => testHost);

  const remind = createReminders({
    threadID: 'home',
    readZone: () => Promise.resolve('UTC'),
    seesAll: () => true,
  });

  // A new reschedule asks, so it waits until the owner answers or the clock moves; every other
  // action goes through.
  const testHost = await startTestHost({
    features: [remind.feature, bench.feature],
    services: [
      timing.service,
      threads.create({
        actorID: 'assistant',
        userID: 'owner',
        operationsFor: () => [],
        isKindNamed: () => true,
        wakeLimit: { times: 4, tells: 'home' },
      }),
    ],
    policy: (_wired, input) => {
      const ruling =
        input.operation === 'reminders.reschedule' && input.check.kind === 'new'
          ? { kind: 'ask' as const, reason: { text: 'a change needs a look', credits: [] } }
          : { kind: 'allow' as const, reason: { text: 'everything else is fine', credits: [] } };

      return Promise.resolve(ruling);
    },
    startMs: Date.parse('2026-12-16T09:00:00.000Z'),
  });

  const owner = testHost.capability();

  return {
    clock: testHost.clock,
    notices: testHost.notices,
    owner,
    approve: async (actionID: string) => {
      const questions = await owner.act('kernel.questions', { state: 'open' });

      invariant(questions.kind === 'done', 'the owner reads the open questions');

      const question = questions.value.find((candidate) => candidate.actionID === actionID);

      invariant(question?.description.kind === 'drawn', 'the asked action has a question');

      return owner.act('kernel.answer', {
        questionID: question.id,
        choice: 'approve',
        seenDescriptionVersion: question.description.version,
      });
    },
    runDue: () => testHost.runWorker('kernel.due'),
    readTimers: () => timing.readTimers(),
  };
}

test('it lets an asked reschedule expire at the new time and keeps the old one', async () => {
  const ctx = await setupTest();

  const set = await ctx.owner.act('reminders.set', {
    text: 'Water the ferns',
    dueAtMs: Date.parse('2026-12-16T12:00:00.000Z'),
  });

  invariant(set.kind === 'done', 'the policy allows a set');

  const asked = await ctx.owner.act('reminders.reschedule', {
    reminderID: set.value.reminderID,
    dueAtMs: Date.parse('2026-12-16T09:05:00.000Z'),
  });

  invariant(asked.kind === 'asked', 'the policy asks about a reschedule');

  ctx.clock.advance(5 * 60_000);

  await ctx.runDue();

  const timers = await ctx.readTimers();

  expect(ctx.notices).toStrictEqual([
    {
      actionID: asked.actionID,
      operation: 'reminders.reschedule',
      once: null,
      cause: [],
      result: { kind: 'expired', actionID: asked.actionID, source: 'operation' },
      question: { shortID: asked.shortID },
    },
  ]);

  expect(timers).toStrictEqual([
    expect.objectContaining({
      dueAtMs: Date.parse('2026-12-16T12:00:00.000Z'),
      state: 'pending',
    }),
  ]);
});

test('it moves the timer when the owner approves a reschedule before the new time', async () => {
  const ctx = await setupTest();

  const set = await ctx.owner.act('reminders.set', {
    text: 'Water the ferns',
    dueAtMs: Date.parse('2026-12-16T12:00:00.000Z'),
  });

  invariant(set.kind === 'done', 'the policy allows a set');

  const asked = await ctx.owner.act('reminders.reschedule', {
    reminderID: set.value.reminderID,
    dueAtMs: Date.parse('2026-12-16T09:05:00.000Z'),
  });

  invariant(asked.kind === 'asked', 'the policy asks about a reschedule');

  await ctx.approve(asked.actionID);

  const timers = await ctx.readTimers();

  expect(timers).toStrictEqual([
    expect.objectContaining({
      dueAtMs: Date.parse('2026-12-16T09:05:00.000Z'),
      state: 'pending',
    }),
  ]);
});

test('it refuses a late approval of a reschedule and keeps the old time', async () => {
  const ctx = await setupTest();

  const set = await ctx.owner.act('reminders.set', {
    text: 'Water the ferns',
    dueAtMs: Date.parse('2026-12-16T12:00:00.000Z'),
  });

  invariant(set.kind === 'done', 'the policy allows a set');

  const asked = await ctx.owner.act('reminders.reschedule', {
    reminderID: set.value.reminderID,
    dueAtMs: Date.parse('2026-12-16T09:05:00.000Z'),
  });

  invariant(asked.kind === 'asked', 'the policy asks about a reschedule');

  ctx.clock.advance(10 * 60_000);

  const answered = await ctx.approve(asked.actionID);
  const timers = await ctx.readTimers();

  expect(answered).toMatchObject({
    kind: 'done',
    value: {
      kind: 'closed',
      state: { kind: 'expired', source: 'operation' },
      result: { kind: 'expired', actionID: asked.actionID, source: 'operation' },
    },
  });

  expect(timers).toStrictEqual([
    expect.objectContaining({
      dueAtMs: Date.parse('2026-12-16T12:00:00.000Z'),
      state: 'pending',
    }),
  ]);
});
