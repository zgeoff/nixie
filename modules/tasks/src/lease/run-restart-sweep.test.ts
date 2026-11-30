import { expect, mock, onTestFinished, test } from 'bun:test';
import { readRecords } from '@heynixie/log/records';
import { writeStepCommit } from '../step/write-step-commit';
import { writeTaskControl } from '../task/write-task-control';
import { createTestClaim } from '../test-utils/create-test-claim';
import { startNextTestWriter } from '../test-utils/start-next-test-writer';
import { startTestTasks } from '../test-utils/start-test-tasks';
import type { TasksTables } from '../types';
import { runRestartSweep } from './run-restart-sweep';
import { setFaultPointHandler } from './set-fault-point-handler';

function setupTest() {
  return startTestTasks();
}

test('it runs the 5 restart sweep steps in order, with steps 3 and 5 through the dependencies', async () => {
  const ctx = await setupTest();

  const calls: string[] = [];

  setFaultPointHandler((id) => {
    calls.push(id);
  });

  onTestFinished(() => {
    setFaultPointHandler(null);
  });

  await runRestartSweep(ctx.context, {
    writeUnknownOutcomes: () => {
      calls.push('unknown outcomes');

      return Promise.resolve();
    },
    sandboxes: {
      removeStaleSandboxes: () => {
        calls.push('stale sandboxes');

        return Promise.resolve();
      },
    },
  });

  expect(calls).toStrictEqual([
    'restart_sweep.step.1',
    'restart_sweep.step.2',
    'unknown outcomes',
    'restart_sweep.step.3',
    'restart_sweep.step.4',
    'stale sandboxes',
    'restart_sweep.step.5',
  ]);
});

test('it frees a lease claimed under the older epoch', async () => {
  const ctx = await setupTest();

  await createTestClaim(ctx.context, 'tidy the inbox');

  const before = await ctx.writer.db
    .$extendTables<TasksTables>()
    .selectFrom('leases')
    .select('holder')
    .executeTakeFirstOrThrow();

  const next = await startNextTestWriter(ctx);

  await runRestartSweep(next.context, {
    writeUnknownOutcomes: mock(() => Promise.resolve()),
    sandboxes: { removeStaleSandboxes: mock(() => Promise.resolve()) },
  });

  const after = await next.writer.db
    .$extendTables<TasksTables>()
    .selectFrom('leases')
    .select('holder')
    .executeTakeFirstOrThrow();

  expect(before.holder).toBe('runner-a');
  expect(after.holder).toBeNull();
});

test('it returns a task running under the older epoch to ready', async () => {
  const ctx = await setupTest();

  await createTestClaim(ctx.context, 'tidy the inbox');

  const before = await ctx.writer.db
    .$extendTables<TasksTables>()
    .selectFrom('tasks')
    .select('state')
    .executeTakeFirstOrThrow();

  const next = await startNextTestWriter(ctx);

  await runRestartSweep(next.context, {
    writeUnknownOutcomes: mock(() => Promise.resolve()),
    sandboxes: { removeStaleSandboxes: mock(() => Promise.resolve()) },
  });

  const after = await next.writer.db
    .$extendTables<TasksTables>()
    .selectFrom('tasks')
    .select(['state', 'started_step_key'])
    .executeTakeFirstOrThrow();

  expect(before.state).toBe('running');
  expect(after).toStrictEqual({ state: 'ready', started_step_key: null });
});

test('it pauses a task running under the older epoch whose pause waited on its step', async () => {
  const ctx = await setupTest();
  const claim = await createTestClaim(ctx.context, 'tidy the inbox');

  await writeTaskControl(ctx.context, { taskID: claim.lease.workID, control: 'pause' });

  const next = await startNextTestWriter(ctx);

  await runRestartSweep(next.context, {
    writeUnknownOutcomes: mock(() => Promise.resolve()),
    sandboxes: { removeStaleSandboxes: mock(() => Promise.resolve()) },
  });

  const after = await next.writer.db
    .$extendTables<TasksTables>()
    .selectFrom('tasks')
    .select(['state', 'started_step_key', 'pause_requested', 'resume_state'])
    .executeTakeFirstOrThrow();

  expect(after).toStrictEqual({
    state: 'paused',
    started_step_key: null,
    pause_requested: 0,
    resume_state: 'ready',
  });
});

test('it records the step that started without a commit as interrupted', async () => {
  const ctx = await setupTest();
  const claim = await createTestClaim(ctx.context, 'tidy the inbox');

  const before = await readRecords(ctx.context.log, {
    afterSequence: 0,
    kinds: ['task.lease_expired', 'task.step_interrupted'],
  });

  const next = await startNextTestWriter(ctx);

  await runRestartSweep(next.context, {
    writeUnknownOutcomes: mock(() => Promise.resolve()),
    sandboxes: { removeStaleSandboxes: mock(() => Promise.resolve()) },
  });

  const records = await readRecords(next.context.log, {
    afterSequence: 0,
    kinds: ['task.lease_expired', 'task.step_interrupted'],
  });

  expect(before).toStrictEqual([]);

  expect(records.map((read) => [read.record.kind, read.record.thread])).toStrictEqual([
    ['task.lease_expired', claim.lease.workID],
    ['task.step_interrupted', claim.lease.workID],
  ]);
});

test('it fires the timers that fell due while nixie was down', async () => {
  const ctx = await setupTest();
  const claim = await createTestClaim(ctx.context, 'check back in a minute');

  await writeStepCommit(ctx.context, claim, {
    next: 'wait',
    records: [],
    acknowledged: [],
    timers: [{ dueAt: 1_060_000 }],
  });

  const before = await ctx.writer.db
    .$extendTables<TasksTables>()
    .selectFrom('timers')
    .select(['due_at', 'fired_at'])
    .executeTakeFirstOrThrow();

  const next = await startNextTestWriter(ctx);

  next.clock.advance(120_000);

  await runRestartSweep(next.context, {
    writeUnknownOutcomes: mock(() => Promise.resolve()),
    sandboxes: { removeStaleSandboxes: mock(() => Promise.resolve()) },
  });

  const timer = await next.writer.db
    .$extendTables<TasksTables>()
    .selectFrom('timers')
    .select(['due_at', 'fired_at'])
    .executeTakeFirstOrThrow();

  expect(before).toStrictEqual({ due_at: 1_060_000, fired_at: null });
  expect(timer).toStrictEqual({ due_at: 1_060_000, fired_at: 1_120_000 });
});

test('it wakes a task whose timer fell due while nixie was down', async () => {
  const ctx = await setupTest();
  const claim = await createTestClaim(ctx.context, 'check back in a minute');

  await writeStepCommit(ctx.context, claim, {
    next: 'wait',
    records: [],
    acknowledged: [],
    timers: [{ dueAt: 1_060_000 }],
  });

  const before = await ctx.writer.db
    .$extendTables<TasksTables>()
    .selectFrom('tasks')
    .select('state')
    .executeTakeFirstOrThrow();

  const next = await startNextTestWriter(ctx);

  next.clock.advance(120_000);

  await runRestartSweep(next.context, {
    writeUnknownOutcomes: mock(() => Promise.resolve()),
    sandboxes: { removeStaleSandboxes: mock(() => Promise.resolve()) },
  });

  const task = await next.writer.db
    .$extendTables<TasksTables>()
    .selectFrom('tasks')
    .select('state')
    .executeTakeFirstOrThrow();

  expect(before.state).toBe('waiting');
  expect(task.state).toBe('ready');
});

test('it writes nothing more when it runs again', async () => {
  const ctx = await setupTest();

  await createTestClaim(ctx.context, 'tidy the inbox');

  const next = await startNextTestWriter(ctx);

  const dependencies = {
    writeUnknownOutcomes: mock(() => Promise.resolve()),
    sandboxes: { removeStaleSandboxes: mock(() => Promise.resolve()) },
  };

  await runRestartSweep(next.context, dependencies);

  const before = await readRecords(next.context.log, { afterSequence: 0 });

  await runRestartSweep(next.context, dependencies);

  const after = await readRecords(next.context.log, { afterSequence: 0 });

  expect(after.map((read) => read.record.sequence)).toStrictEqual(
    before.map((read) => read.record.sequence),
  );
});
