import { expect, mock, test } from 'bun:test';
import { readRecords } from '@heynixie/log/records';
import { waitForCondition } from '@heynixie/testing';
import invariant from 'tiny-invariant';
import { createConversationTask } from '../conversation/create-conversation-task';
import { markBeforeTurnFailure } from '../step/mark-before-turn-failure';
import { markHoldRefusal } from '../step/mark-hold-refusal';
import { readTestLeases } from '../test-utils/read-test-leases';
import { seedDefinitionTask } from '../test-utils/seed-definition-task';
import { startTestTasks } from '../test-utils/start-test-tasks';
import { useStubHold } from '../test-utils/use-stub-hold';
import { writeTestTriggerFire } from '../test-utils/write-test-trigger-fire';
import type { StepInput, StepResult, TasksTables } from '../types';
import { claimTask } from './projection/claim-task';
import { writeInboxRecords } from './projection/write-inbox-records';
import { runTaskStep } from './run-task-step';
import { writeTaskControl } from './write-task-control';

async function setupTest() {
  const tasks = await startTestTasks();

  return { ...tasks, db: tasks.writer.db.$extendTables<TasksTables>() };
}

test('it gives the step its unread inbox and commits what the step returns', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runStep = mock<(input: StepInput) => Promise<StepResult>>(() =>
    Promise.resolve({ next: 'wait', records: [], acknowledged: [2] }),
  );

  await writeInboxRecords(ctx.context, [
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      erasable: { text: 'what is on today?' },
    },
  ]);

  const claim = await claimTask(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  invariant(claim);

  await runTaskStep(ctx.context, claim, {
    runStep,
    leaseMs: 60_000,
    logger: () => {},
    maxStepErrors: 3,
    retryDelayMs: 30_000,
    maxRetryDelayMs: 300_000,
  });

  const task = await ctx.db.selectFrom('tasks').selectAll().executeTakeFirstOrThrow();

  expect(runStep.mock.calls).toMatchObject([
    [
      {
        taskID: 'conversation',
        stepKey: 'conversation:1',
        inbox: [{ sequence: 2, erasable: { fields: { text: 'what is on today?' } } }],
        sessionBoundary: null,
      },
    ],
  ]);

  expect(task).toMatchObject({ state: 'waiting', read_cursor: 2 });
});

test('it gives the next step the session boundary the last commit recorded', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runStep = mock<(input: StepInput) => Promise<StepResult>>(() =>
    Promise.resolve({ next: 'wait', records: [], acknowledged: [] }),
  );

  await writeInboxRecords(ctx.context, [
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      erasable: { text: 'what is on today?' },
    },
  ]);

  const first = await claimTask(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  invariant(first);

  await runTaskStep(ctx.context, first, {
    runStep: () =>
      Promise.resolve<StepResult>({
        next: 'continue',
        records: [],
        acknowledged: [2],
        sessionBoundary: 'boundary-1',
      }),
    leaseMs: 60_000,
    logger: () => {},
    maxStepErrors: 3,
    retryDelayMs: 30_000,
    maxRetryDelayMs: 300_000,
  });

  const next = await claimTask(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  invariant(next);

  await runTaskStep(ctx.context, next, {
    runStep,
    leaseMs: 60_000,
    logger: () => {},
    maxStepErrors: 3,
    retryDelayMs: 30_000,
    maxRetryDelayMs: 300_000,
  });

  expect(runStep.mock.calls).toMatchObject([
    [{ stepKey: 'conversation:2', sessionBoundary: 'boundary-1' }],
  ]);
});

test('it records the error when the step throws', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  await writeInboxRecords(ctx.context, [
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      erasable: { text: 'what is on today?' },
    },
  ]);

  const claim = await claimTask(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  invariant(claim);

  await runTaskStep(ctx.context, claim, {
    runStep: () => Promise.reject(new Error('the model profile is unreachable')),
    leaseMs: 60_000,
    logger: () => {},
    maxStepErrors: 3,
    retryDelayMs: 30_000,
    maxRetryDelayMs: 300_000,
  });

  const task = await ctx.db.selectFrom('tasks').selectAll().executeTakeFirstOrThrow();

  expect(task).toMatchObject({ state: 'ready', step_errors: 1, read_cursor: 0 });
});

test('it records the error when the commit refuses what the step returned', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  await writeInboxRecords(ctx.context, [
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      erasable: { text: 'what is on today?' },
    },
  ]);

  const claim = await claimTask(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  invariant(claim);

  await runTaskStep(ctx.context, claim, {
    runStep: () =>
      Promise.resolve<StepResult>({
        next: 'wait',
        records: [],
        acknowledged: [2],
        timers: [{ dueAt: Number.NaN }],
      }),
    leaseMs: 60_000,
    logger: () => {},
    maxStepErrors: 3,
    retryDelayMs: 30_000,
    maxRetryDelayMs: 300_000,
  });

  const task = await ctx.db.selectFrom('tasks').selectAll().executeTakeFirstOrThrow();

  expect(task).toMatchObject({ state: 'ready', step_errors: 1, read_cursor: 0 });
});

test('it aborts the step and commits nothing once the lease is lost', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const seen = { aborted: false };

  await writeInboxRecords(ctx.context, [
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      erasable: { text: 'what is on today?' },
    },
  ]);

  const claim = await claimTask(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  invariant(claim);

  await runTaskStep(ctx.context, claim, {
    runStep: async (input) => {
      await waitForCondition(() => ctx.clock.countPending() === 1);

      ctx.clock.advance(60_000);

      await waitForCondition(() => input.signal.aborted);

      seen.aborted = input.signal.aborted;

      return { next: 'done', records: [], acknowledged: [2] };
    },
    leaseMs: 60_000,
    logger: () => {},
    maxStepErrors: 3,
    retryDelayMs: 30_000,
    maxRetryDelayMs: 300_000,
  });

  const task = await ctx.db.selectFrom('tasks').selectAll().executeTakeFirstOrThrow();

  expect(seen.aborted).toBeTrue();
  expect(task).toMatchObject({ state: 'running', committed_steps: 0 });
});

test('it aborts a running step that the user stops, and commits nothing', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  await writeInboxRecords(ctx.context, [
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      erasable: { text: 'what is on today?' },
    },
  ]);

  const claim = await claimTask(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  invariant(claim);

  const errored = await runTaskStep(ctx.context, claim, {
    runStep: async (input) => {
      await writeTaskControl(ctx.context, { taskID: 'conversation', control: 'stop' });
      await waitForCondition(() => input.signal.aborted);

      input.signal.throwIfAborted();

      return { next: 'wait', records: [], acknowledged: [2] };
    },
    leaseMs: 60_000,
    logger: () => {},
    maxStepErrors: 3,
    retryDelayMs: 30_000,
    maxRetryDelayMs: 300_000,
  });

  const task = await ctx.db
    .selectFrom('tasks')
    .select(['state', 'committed_steps', 'step_errors'])
    .executeTakeFirstOrThrow();

  expect(errored).toBeNull();
  expect(task).toStrictEqual({ state: 'stopped', committed_steps: 0, step_errors: 0 });
});

test('it tells a running step that the user interrupted it, and commits what the step returns', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  await writeInboxRecords(ctx.context, [
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      erasable: { text: 'what is on today?' },
    },
  ]);

  const claim = await claimTask(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  invariant(claim);

  const seen = { isSignalAborted: true };

  await runTaskStep(ctx.context, claim, {
    runStep: async (input) => {
      await writeTaskControl(ctx.context, { taskID: 'conversation', control: 'interrupt' });
      await waitForCondition(() => input.interrupt.aborted);

      seen.isSignalAborted = input.signal.aborted;

      return { next: 'wait', records: [], acknowledged: [2] };
    },
    leaseMs: 60_000,
    logger: () => {},
    maxStepErrors: 3,
    retryDelayMs: 30_000,
    maxRetryDelayMs: 300_000,
  });

  const task = await ctx.db
    .selectFrom('tasks')
    .select(['state', 'committed_steps'])
    .executeTakeFirstOrThrow();

  expect(seen.isSignalAborted).toBeFalse();
  expect(task).toStrictEqual({ state: 'waiting', committed_steps: 1 });
});

test('it commits nothing for a step held for the spending stop, and returns the task to ready with its lease free', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  await writeInboxRecords(ctx.context, [
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      erasable: { text: 'what is on today?' },
    },
  ]);

  const claim = await claimTask(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  invariant(claim);

  await runTaskStep(ctx.context, claim, {
    runStep: () =>
      Promise.resolve({ next: 'continue', records: [], acknowledged: [2], isHeld: true }),
    leaseMs: 60_000,
    logger: () => {},
    maxStepErrors: 3,
    retryDelayMs: 30_000,
    maxRetryDelayMs: 300_000,
  });

  const task = await ctx.db
    .selectFrom('tasks')
    .select(['state', 'committed_steps', 'read_cursor', 'step_errors'])
    .executeTakeFirstOrThrow();

  const leases = await readTestLeases(ctx.writer);
  const next = await claimTask(ctx.context, { holder: 'runner-b', leaseMs: 60_000 });

  expect(task).toStrictEqual({
    state: 'ready',
    committed_steps: 0,
    read_cursor: 0,
    step_errors: 0,
  });

  expect(leases).toContainEqual({
    kind: 'task',
    workID: 'conversation',
    holder: null,
    generation: 1,
  });

  expect(next?.stepKey).toBe('conversation:1');
});

test('it keeps a stopped state when the task was stopped during a step held for the spending stop', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  await writeInboxRecords(ctx.context, [
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      erasable: { text: 'what is on today?' },
    },
  ]);

  const claim = await claimTask(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  invariant(claim);

  await runTaskStep(ctx.context, claim, {
    runStep: async () => {
      await writeTaskControl(ctx.context, { taskID: 'conversation', control: 'stop' });

      return { next: 'continue', records: [], acknowledged: [], isHeld: true };
    },
    leaseMs: 60_000,
    logger: () => {},
    maxStepErrors: 3,
    retryDelayMs: 30_000,
    maxRetryDelayMs: 300_000,
  });

  const task = await ctx.db.selectFrom('tasks').select('state').executeTakeFirstOrThrow();

  expect(task.state).toBe('stopped');
});

test('it counts no step error when the step failed while the spending stop stands, and keeps the task ready with its inbox unread', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  await writeInboxRecords(ctx.context, [
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      erasable: { text: 'what is on today?' },
    },
  ]);

  const claim = await claimTask(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  invariant(claim);
  useStubHold('spend').hold();

  const errored = await runTaskStep(ctx.context, claim, {
    runStep: () => Promise.reject(new Error('the model API refused the request')),
    leaseMs: 60_000,
    logger: () => {},
    maxStepErrors: 3,
    retryDelayMs: 30_000,
    maxRetryDelayMs: 300_000,
  });

  const task = await ctx.db.selectFrom('tasks').selectAll().executeTakeFirstOrThrow();

  const kinds = await readRecords(ctx.context.log, {
    afterSequence: 0,
    kinds: ['task.step_errored'],
  });

  expect(errored).toBeNull();
  expect(kinds).toStrictEqual([]);
  expect(task).toMatchObject({ state: 'ready', step_errors: 0, read_cursor: 0 });
});

test('it counts the step error of a failed step when no stop stands', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  await writeInboxRecords(ctx.context, [
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      erasable: { text: 'what is on today?' },
    },
  ]);

  const claim = await claimTask(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  invariant(claim);

  await runTaskStep(ctx.context, claim, {
    runStep: () => Promise.reject(new Error('the model API refused the request')),
    leaseMs: 60_000,
    logger: () => {},
    maxStepErrors: 3,
    retryDelayMs: 30_000,
    maxRetryDelayMs: 300_000,
  });

  const task = await ctx.db.selectFrom('tasks').selectAll().executeTakeFirstOrThrow();

  expect(task).toMatchObject({ state: 'ready', step_errors: 1 });
});

test('it counts the step error of a step that failed before its model turn, though the stop stands', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  await writeInboxRecords(ctx.context, [
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      erasable: { text: 'what is on today?' },
    },
  ]);

  const claim = await claimTask(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  invariant(claim);
  useStubHold('spend').hold();

  const failure = new Error('the approved call failed');

  markBeforeTurnFailure(failure);

  await runTaskStep(ctx.context, claim, {
    runStep: () => Promise.reject(failure),
    leaseMs: 60_000,
    logger: () => {},
    maxStepErrors: 3,
    retryDelayMs: 30_000,
    maxRetryDelayMs: 300_000,
  });

  const task = await ctx.db.selectFrom('tasks').selectAll().executeTakeFirstOrThrow();

  expect(task).toMatchObject({ state: 'ready', step_errors: 1 });
});

test('it counts no step error when the gateway refused the step, though the route has cleared since', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  await writeInboxRecords(ctx.context, [
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      erasable: { text: 'what is on today?' },
    },
  ]);

  const claim = await claimTask(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  invariant(claim);

  const refusal = new Error('the route reached its day limit');

  markHoldRefusal(refusal);

  const errored = await runTaskStep(ctx.context, claim, {
    runStep: () => Promise.reject(refusal),
    leaseMs: 60_000,
    logger: () => {},
    maxStepErrors: 3,
    retryDelayMs: 30_000,
    maxRetryDelayMs: 300_000,
  });

  const task = await ctx.db.selectFrom('tasks').selectAll().executeTakeFirstOrThrow();

  expect(errored).toBeNull();
  expect(task).toMatchObject({ state: 'ready', step_errors: 0 });
});

test('it ends a failed step held, with no step error, when the hold the step set gives true', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  await writeInboxRecords(ctx.context, [
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      erasable: { text: 'what is on today?' },
    },
  ]);

  const claim = await claimTask(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  invariant(claim);

  const errored = await runTaskStep(ctx.context, claim, {
    runStep: (input) => {
      input.holdEndingsWhen(() => Promise.resolve(true));

      return Promise.reject(new Error('the guest failed with the forgotten text'));
    },
    leaseMs: 60_000,
    logger: () => {},
    maxStepErrors: 3,
    retryDelayMs: 30_000,
    maxRetryDelayMs: 300_000,
  });

  const task = await ctx.db
    .selectFrom('tasks')
    .select(['state', 'step_errors', 'read_cursor'])
    .executeTakeFirstOrThrow();

  const records = await readRecords(ctx.context.log, {
    afterSequence: 0,
    kinds: ['task.step_errored', 'task.step_interrupted'],
  });

  expect(errored).toBeNull();
  expect(task).toStrictEqual({ state: 'ready', step_errors: 0, read_cursor: 0 });

  expect(records.map((entry) => [entry.record.kind, entry.record.payload])).toStrictEqual([
    ['task.step_interrupted', { taskID: 'conversation', stepKey: 'conversation:1', isHeld: true }],
  ]);
});

test('it ends a step held, with no step error, when a read before the runner fails and the setup hold gives true', async () => {
  const ctx = await setupTest();

  const taskID = await seedDefinitionTask(ctx, {
    definitionID: 'water-the-tomatoes',
    definitionHash: 'hash-1',
  });

  await writeTestTriggerFire(ctx.context, taskID, { definitionHash: 'hash-missing' });

  const claim = await claimTask(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  invariant(claim);

  const runStep = mock<(input: StepInput) => Promise<StepResult>>(() =>
    Promise.resolve({ next: 'wait', records: [], acknowledged: [] }),
  );

  const errored = await runTaskStep(ctx.context, claim, {
    runStep,
    holdSetupEndingsWhen: () => () => Promise.resolve(true),
    leaseMs: 60_000,
    logger: () => {},
    maxStepErrors: 3,
    retryDelayMs: 30_000,
    maxRetryDelayMs: 300_000,
  });

  const records = await readRecords(ctx.context.log, {
    afterSequence: 0,
    thread: taskID,
    kinds: ['task.step_errored', 'task.step_interrupted'],
  });

  expect({
    errored,
    calls: runStep.mock.calls.length,
    endings: records.map((entry) => [entry.record.kind, entry.record.payload['isHeld']]),
  }).toStrictEqual({
    errored: null,
    calls: 0,
    endings: [['task.step_interrupted', true]],
  });
});

test("it drops the setup hold once the runner's step starts, and commits a step whose runner set none", async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  await writeInboxRecords(ctx.context, [
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      erasable: { text: 'is the bakery open?' },
    },
  ]);

  const claim = await claimTask(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  invariant(claim);

  await runTaskStep(ctx.context, claim, {
    runStep: () => Promise.resolve({ next: 'wait', records: [], acknowledged: [2] }),
    holdSetupEndingsWhen: () => () => Promise.resolve(true),
    leaseMs: 60_000,
    logger: () => {},
    maxStepErrors: 3,
    retryDelayMs: 30_000,
    maxRetryDelayMs: 300_000,
  });

  const task = await ctx.db.selectFrom('tasks').select('state').executeTakeFirstOrThrow();

  expect(task).toStrictEqual({ state: 'waiting' });
});

test('it ends a step held and commits nothing of its result when the hold the step set gives true', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  await writeInboxRecords(ctx.context, [
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      erasable: { text: 'what is on today?' },
    },
  ]);

  const claim = await claimTask(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  invariant(claim);

  await runTaskStep(ctx.context, claim, {
    runStep: (input) => {
      input.holdEndingsWhen(() => Promise.resolve(true));

      return Promise.resolve({ next: 'wait', records: [], acknowledged: [2] });
    },
    leaseMs: 60_000,
    logger: () => {},
    maxStepErrors: 3,
    retryDelayMs: 30_000,
    maxRetryDelayMs: 300_000,
  });

  const task = await ctx.db
    .selectFrom('tasks')
    .select(['state', 'committed_steps', 'read_cursor'])
    .executeTakeFirstOrThrow();

  const leases = await readTestLeases(ctx.writer);

  expect(task).toStrictEqual({ state: 'ready', committed_steps: 0, read_cursor: 0 });

  expect(leases).toContainEqual({
    kind: 'task',
    workID: 'conversation',
    holder: null,
    generation: 1,
  });
});

test('it writes no empty commit for a step that failed under the spending stop when the hold the step set gives true', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  await writeInboxRecords(ctx.context, [
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      erasable: { text: 'what is on today?' },
    },
  ]);

  const claim = await claimTask(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  invariant(claim);
  useStubHold('spend').hold();

  await runTaskStep(ctx.context, claim, {
    runStep: (input) => {
      input.holdEndingsWhen(() => Promise.resolve(true));

      return Promise.reject(new Error('the model API refused the request'));
    },
    leaseMs: 60_000,
    logger: () => {},
    maxStepErrors: 3,
    retryDelayMs: 30_000,
    maxRetryDelayMs: 300_000,
  });

  const records = await readRecords(ctx.context.log, {
    afterSequence: 0,
    kinds: ['task.step_committed', 'task.step_errored', 'task.step_interrupted'],
  });

  expect(records.map((entry) => entry.record.kind)).toStrictEqual(['task.step_interrupted']);
});

test('it commits a step whose hold gives false', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  await writeInboxRecords(ctx.context, [
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      erasable: { text: 'what is on today?' },
    },
  ]);

  const claim = await claimTask(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  invariant(claim);

  await runTaskStep(ctx.context, claim, {
    runStep: (input) => {
      input.holdEndingsWhen(() => Promise.resolve(false));

      return Promise.resolve({ next: 'wait', records: [], acknowledged: [2] });
    },
    leaseMs: 60_000,
    logger: () => {},
    maxStepErrors: 3,
    retryDelayMs: 30_000,
    maxRetryDelayMs: 300_000,
  });

  const task = await ctx.db
    .selectFrom('tasks')
    .select(['state', 'committed_steps', 'read_cursor'])
    .executeTakeFirstOrThrow();

  expect(task).toStrictEqual({ state: 'waiting', committed_steps: 1, read_cursor: 2 });
});
