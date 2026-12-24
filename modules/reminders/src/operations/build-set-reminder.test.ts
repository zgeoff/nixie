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

  // A new reminder action asks, so its approval stays open until the owner answers or the clock
  // moves past it; the answer and the answered action go through.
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
        input.operation.startsWith('reminders.') && input.check.kind === 'new'
          ? { kind: 'ask' as const, reason: { text: 'a reminder needs a look', credits: [] } }
          : { kind: 'allow' as const, reason: { text: 'answers go through', credits: [] } };

      return Promise.resolve(ruling);
    },
    startMs: Date.parse('2026-12-16T09:00:00.000Z'),
  });

  const owner = testHost.capability();
  const operation = remind.feature.operations['reminders.set'];

  return {
    clock: testHost.clock,
    notices: testHost.notices,
    owner,
    approve: async (actionID: string, edits: readonly { path: string[]; value: number }[] = []) => {
      const questions = await owner.act('kernel.questions', { state: 'open' });

      invariant(questions.kind === 'done', 'the owner reads the open questions');

      const question = questions.value.find((candidate) => candidate.actionID === actionID);

      invariant(question?.description.kind === 'drawn', 'the asked action has a question');

      return owner.act('kernel.answer', {
        questionID: question.id,
        choice: 'approve',
        seenDescriptionVersion: question.description.version,
        edits: [...edits],
      });
    },
    runDue: () => testHost.runWorker('kernel.due'),
    readTimers: () => timing.readTimers(),
    describe: (text: string, dueAtMs: number) =>
      testHost.read(remind.feature, (tx) =>
        Promise.resolve(operation.describe({ text, dueAtMs }, tx)),
      ),
    readExpiry: (text: string, dueAtMs: number) =>
      testHost.read(remind.feature, (tx) =>
        Promise.resolve(operation.expiresAtMs?.({ text, dueAtMs }, tx)),
      ),
  };
}

test('it describes the reminder for an approval with its text and due time, each editable', async () => {
  const ctx = await setupTest();
  const description = await ctx.describe('Water the ferns', Date.parse('2027-01-01T09:00:00.000Z'));

  expect(description).toStrictEqual({
    sentence: 'Set a reminder',
    fields: [
      { label: 'Reminder', value: 'Water the ferns', edit: { path: ['text'], kind: 'text' } },
      {
        label: 'Due',
        value: '2027-01-01T09:00:00.000Z',
        edit: { path: ['dueAtMs'], kind: 'time' },
      },
    ],
  });
});

test('it lets an approval expire at the due time, so a late yes never sets a past reminder', async () => {
  const ctx = await setupTest();

  const expiresAtMs = await ctx.readExpiry(
    'Water the ferns',
    Date.parse('2027-01-01T09:00:00.000Z'),
  );

  expect(expiresAtMs).toBe(Date.parse('2027-01-01T09:00:00.000Z'));
});

test('it lets an asked set expire at its due time and arms no timer', async () => {
  const ctx = await setupTest();

  const asked = await ctx.owner.act('reminders.set', {
    text: 'Water the ferns',
    dueAtMs: Date.parse('2026-12-16T09:01:00.000Z'),
  });

  invariant(asked.kind === 'asked', 'the policy asks about every action');

  ctx.clock.advance(60_000);

  await ctx.runDue();

  const timers = await ctx.readTimers();

  expect(ctx.notices).toStrictEqual([
    {
      actionID: asked.actionID,
      operation: 'reminders.set',
      once: null,
      cause: [],
      result: { kind: 'expired', actionID: asked.actionID, source: 'operation' },
      question: { shortID: asked.shortID },
    },
  ]);

  expect(timers).toStrictEqual([]);
});

test('it sets the reminder and arms its timer when the owner approves before the due time', async () => {
  const ctx = await setupTest();

  const asked = await ctx.owner.act('reminders.set', {
    text: 'Water the ferns',
    dueAtMs: Date.parse('2026-12-16T09:05:00.000Z'),
  });

  invariant(asked.kind === 'asked', 'the policy asks about every reminder action');

  const answered = await ctx.approve(asked.actionID);
  const timers = await ctx.readTimers();

  expect(answered).toMatchObject({
    kind: 'done',
    value: {
      kind: 'answered',
      result: { kind: 'done', actionID: asked.actionID, value: { kind: 'set' } },
    },
  });

  expect(timers).toMatchObject([{ dueAtMs: Date.parse('2026-12-16T09:05:00.000Z') }]);
});

test('it arms no timer when the owner approves after the due time has passed', async () => {
  const ctx = await setupTest();

  const asked = await ctx.owner.act('reminders.set', {
    text: 'Water the ferns',
    dueAtMs: Date.parse('2026-12-16T09:05:00.000Z'),
  });

  invariant(asked.kind === 'asked', 'the policy asks about every reminder action');

  ctx.clock.advance(10 * 60_000);

  const answered = await ctx.approve(asked.actionID);
  const timers = await ctx.readTimers();

  expect(answered).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: {
      kind: 'closed',
      state: { kind: 'expired', atMs: Date.parse('2026-12-16T09:10:00.000Z'), source: 'operation' },
      result: { kind: 'expired', actionID: asked.actionID, source: 'operation' },
    },
    sources: expect.any(Array),
  });

  expect(timers).toStrictEqual([]);
});

test('it refuses the reminder as in the past when the owner approves it with a due time already gone', async () => {
  const ctx = await setupTest();

  const asked = await ctx.owner.act('reminders.set', {
    text: 'Water the ferns',
    dueAtMs: Date.parse('2026-12-16T09:05:00.000Z'),
  });

  invariant(asked.kind === 'asked', 'the policy asks about every reminder action');

  const answered = await ctx.approve(asked.actionID, [
    { path: ['dueAtMs'], value: Date.parse('2026-12-16T08:00:00.000Z') },
  ]);

  const timers = await ctx.readTimers();

  expect(answered).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: {
      kind: 'answered',
      result: {
        kind: 'refused',
        actionID: asked.actionID,
        refusal: { kind: 'in-the-past', nowMs: Date.parse('2026-12-16T09:00:00.000Z') },
        edits: [{ path: ['dueAtMs'], label: 'Due', value: Date.parse('2026-12-16T08:00:00.000Z') }],
      },
    },
    sources: expect.any(Array),
  });

  expect(timers).toStrictEqual([]);
});
