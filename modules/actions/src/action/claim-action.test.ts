import { expect, test } from 'bun:test';
import {
  exemptTaskInTransaction,
  pauseNixieInTransaction,
  resumeNixieInTransaction,
} from '@heynixie/log/pause';
import { withWriteTransaction } from '@heynixie/log/records';
import { buildLogSeeder } from '@heynixie/log/test-utils';
import { writeStepCommit } from '@heynixie/tasks/runner';
import { writeTaskControl, writeTaskResume } from '@heynixie/tasks/task';
import { buildTaskSeeder } from '@heynixie/tasks/test-utils';
import { buildActionSeeder } from '../test-utils/build-action-seeder';
import { createTestStep } from '../test-utils/create-test-step';
import { queueTestAction } from '../test-utils/queue-test-action';
import { startTestActions } from '../test-utils/start-test-actions';
import type { ActionsTables } from '../types';
import { claimAction } from './claim-action';
import { makeQueueRunnerActions } from './make-queue-runner-actions';
import { waitForActionOutcome } from './wait-for-action-outcome';

async function setupTest() {
  const actions = await startTestActions();

  const definitions = { snapshotHash: 'sha256:test' };
  const queue = makeQueueRunnerActions(actions.context);

  return {
    ...actions,
    db: actions.writer.db.$extendTables<ActionsTables>(),
    queueRunnerAction: (taskID: string, stepKey: string) =>
      withWriteTransaction(actions.writer, (tx) =>
        queue(tx, {
          taskID,
          stepKey,
          actions: [
            {
              tool: 'coding.stop',
              args: { session: 'atc:cloud.3f9a1c2e.00000001', origin: 'started' },
              hashParts: ['stop'],
              causedBy: { kind: 'record', sequence: 1 },
            },
          ],
        }),
      ),
    seed: buildActionSeeder({ context: actions.context }),
    taskSeed: buildTaskSeeder({ context: actions.context }),
    definitions,
    pauseNixie: () =>
      withWriteTransaction(actions.writer, (tx) =>
        pauseNixieInTransaction(tx, actions.context.log, {
          cause: 'owner',
          recoveryID: null,
          by: 'session-a',
          definitions,
        }),
      ),
    resumeNixie: () =>
      withWriteTransaction(actions.writer, (tx) =>
        resumeNixieInTransaction(tx, actions.context.log, { by: 'session-a', definitions }),
      ),
    exemptTask: (taskID: string) =>
      withWriteTransaction(actions.writer, (tx) =>
        exemptTaskInTransaction(tx, actions.context.log, {
          taskID,
          by: 'session-a',
          definitions,
        }),
      ),
  };
}

test('it claims a due pending action with an action lease at generation 1', async () => {
  const ctx = await setupTest();
  const step = await createTestStep(ctx.context);

  const queued = await queueTestAction(ctx.context, {
    step,
    tool: 'test.send',
    actionHash: 'sha256:send-1',
    arguments: { to: 'team' },
    decision: { outcome: 'allow', stage: 4, rule: { id: 'test-rule', revision: 1 } },
  });

  const lease = await claimAction(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  expect(lease).toStrictEqual({
    kind: 'action',
    workID: queued.actionID,
    holder: 'runner-a',
    generation: 1,
    epoch: ctx.writer.epoch,
    expiresAt: 1_060_000,
  });
});

test('it leaves an action whose next attempt is not yet due', async () => {
  const ctx = await setupTest();
  const step = await createTestStep(ctx.context);

  await queueTestAction(ctx.context, {
    step,
    tool: 'test.send',
    actionHash: 'sha256:send-1',
    arguments: { to: 'team' },
    decision: { outcome: 'allow', stage: 4, rule: { id: 'test-rule', revision: 1 } },
  });

  await ctx.db.updateTable('actions').set({ next_attempt_at: 1_030_000 }).execute();

  const lease = await claimAction(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  expect(lease).toBeNull();
});

test('it leaves a settled action', async () => {
  const ctx = await setupTest();
  const step = await createTestStep(ctx.context);

  await queueTestAction(ctx.context, {
    step,
    tool: 'test.send',
    actionHash: 'sha256:send-1',
    arguments: { to: 'team' },
    decision: { outcome: 'allow', stage: 4, rule: { id: 'test-rule', revision: 1 } },
  });

  await ctx.db.updateTable('actions').set({ status: 'done' }).execute();

  const lease = await claimAction(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  expect(lease).toBeNull();
});

test('it leaves an action whose lease another runner holds', async () => {
  const ctx = await setupTest();
  const step = await createTestStep(ctx.context);

  await queueTestAction(ctx.context, {
    step,
    tool: 'test.send',
    actionHash: 'sha256:send-1',
    arguments: { to: 'team' },
    decision: { outcome: 'allow', stage: 4, rule: { id: 'test-rule', revision: 1 } },
  });

  await claimAction(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  const lease = await claimAction(ctx.context, { holder: 'runner-b', leaseMs: 60_000 });

  expect(lease).toBeNull();
});

test('it holds an action that never started while its task is paused', async () => {
  const ctx = await setupTest();
  const step = await createTestStep(ctx.context);

  await queueTestAction(ctx.context, {
    step,
    tool: 'test.send',
    actionHash: 'sha256:send-1',
    arguments: { to: 'team' },
    decision: { outcome: 'allow', stage: 4, rule: { id: 'test-rule', revision: 1 } },
  });

  await writeTaskControl(ctx.context, { taskID: step.lease.workID, control: 'pause' });
  await writeStepCommit(ctx.context, step, { next: 'wait', records: [], acknowledged: [] });

  const lease = await claimAction(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  expect(lease).toBeNull();
});

test('it holds an action that never started once its task is closed', async () => {
  const ctx = await setupTest();
  const step = await createTestStep(ctx.context);

  await queueTestAction(ctx.context, {
    step,
    tool: 'test.send',
    actionHash: 'sha256:send-1',
    arguments: { to: 'team' },
    decision: { outcome: 'allow', stage: 4, rule: { id: 'test-rule', revision: 1 } },
  });

  await writeTaskControl(ctx.context, { taskID: step.lease.workID, control: 'close' });

  const lease = await claimAction(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  expect(lease).toBeNull();
});

test('it never claims an action that a stop cancelled before its first attempt, after the task restarts', async () => {
  const ctx = await setupTest();
  const step = await createTestStep(ctx.context);

  const queued = await queueTestAction(ctx.context, {
    step,
    tool: 'test.send',
    actionHash: 'sha256:send-1',
    arguments: { to: 'team' },
    decision: { outcome: 'allow', stage: 4, rule: { id: 'test-rule', revision: 1 } },
  });

  await writeTaskControl(ctx.context, { taskID: step.lease.workID, control: 'stop' });
  await writeTaskControl(ctx.context, { taskID: step.lease.workID, control: 'restart' });

  const lease = await claimAction(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  const view = await waitForActionOutcome(ctx.context, queued.actionID, {
    timeoutMs: 0,
    ownerName: 'the owner',
  });

  expect(lease).toBeNull();

  expect(view).toStrictEqual({
    status: 'cancelled',
    actionID: queued.actionID,
    message: 'the task was stopped before it ran',
  });
});

test('it claims an action with a started attempt after a stop and a restart of its task', async () => {
  const ctx = await setupTest();
  const step = await createTestStep(ctx.context);

  const queued = await queueTestAction(ctx.context, {
    step,
    tool: 'test.send',
    actionHash: 'sha256:send-1',
    arguments: { to: 'team' },
    decision: { outcome: 'allow', stage: 4, rule: { id: 'test-rule', revision: 1 } },
  });

  await ctx.db.updateTable('actions').set({ attempt_count: 1 }).execute();

  await writeTaskControl(ctx.context, { taskID: step.lease.workID, control: 'stop' });
  await writeTaskControl(ctx.context, { taskID: step.lease.workID, control: 'restart' });

  const lease = await claimAction(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  expect(lease?.workID).toBe(queued.actionID);
});

test('it claims an action with a started attempt while its task is paused', async () => {
  const ctx = await setupTest();
  const step = await createTestStep(ctx.context);

  const queued = await queueTestAction(ctx.context, {
    step,
    tool: 'test.send',
    actionHash: 'sha256:send-1',
    arguments: { to: 'team' },
    decision: { outcome: 'allow', stage: 4, rule: { id: 'test-rule', revision: 1 } },
  });

  await writeTaskControl(ctx.context, { taskID: step.lease.workID, control: 'pause' });
  await writeStepCommit(ctx.context, step, { next: 'wait', records: [], acknowledged: [] });

  await ctx.db.updateTable('actions').set({ attempt_count: 1 }).execute();

  const lease = await claimAction(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  expect(lease?.workID).toBe(queued.actionID);
});

test('it claims no queued action while nixie is paused', async () => {
  const ctx = await setupTest();
  const step = await createTestStep(ctx.context);

  await ctx.seed.action({ step });
  await ctx.pauseNixie();

  const lease = await claimAction(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  expect(lease).toBeNull();
});

test('it claims no action with a started attempt and a due retry while nixie is paused', async () => {
  const ctx = await setupTest();
  const step = await createTestStep(ctx.context);

  await ctx.seed.pendingRetryScheduledAction({ step });
  await ctx.pauseNixie();

  ctx.clock.advance(3_600_000);

  const lease = await claimAction(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  expect(lease).toBeNull();
});

test('it claims the action of an exempt task while nixie is paused, though a paused task has the earlier action', async () => {
  const ctx = await setupTest();
  const pausedStep = await createTestStep(ctx.context);

  await ctx.seed.action({ step: pausedStep });

  ctx.clock.advance(1000);

  const exemptStep = await createTestStep(ctx.context);
  const exempt = await ctx.seed.action({ step: exemptStep });

  await ctx.pauseNixie();
  await ctx.exemptTask(exemptStep.lease.workID);

  const lease = await claimAction(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  expect(lease?.workID).toBe(exempt.action_id);
});

test('it claims the action of a done task once the resume of the task exempts it while nixie is paused', async () => {
  const ctx = await setupTest();
  const step = await createTestStep(ctx.context);
  const queued = await ctx.seed.action({ step });

  await writeStepCommit(ctx.context, step, { next: 'done', records: [], acknowledged: [] });

  await ctx.pauseNixie();

  await writeTaskResume(ctx.context, { taskID: step.lease.workID, by: 'host' });

  const lease = await claimAction(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  expect(lease?.workID).toBe(queued.action_id);
});

test('it leaves a queued action of a held tool prefix pending, and claims it once the prefix is free', async () => {
  const ctx = await setupTest();
  const step = await createTestStep(ctx.context);

  await queueTestAction(ctx.context, {
    step,
    tool: 'computer.run',
    actionHash: 'sha256:run-1',
    arguments: { command: 'ls' },
    decision: { outcome: 'allow', stage: 4, rule: { id: 'test-rule', revision: 1 } },
  });

  const held = await claimAction(ctx.context, {
    holder: 'runner-a',
    leaseMs: 60_000,
    readHeldToolPrefixes: () => ['computer.'],
  });

  const free = await claimAction(ctx.context, {
    holder: 'runner-a',
    leaseMs: 60_000,
    readHeldToolPrefixes: () => [],
  });

  expect([held, free?.holder]).toStrictEqual([null, 'runner-a']);
});

test('it claims an action of another tool while a prefix is held', async () => {
  const ctx = await setupTest();
  const step = await createTestStep(ctx.context);

  await queueTestAction(ctx.context, {
    step,
    tool: 'test.send',
    actionHash: 'sha256:send-1',
    arguments: { to: 'team' },
    decision: { outcome: 'allow', stage: 4, rule: { id: 'test-rule', revision: 1 } },
  });

  const lease = await claimAction(ctx.context, {
    holder: 'runner-a',
    leaseMs: 60_000,
    readHeldToolPrefixes: () => ['computer.'],
  });

  expect(lease?.holder).toBe('runner-a');
});

test('it reads the held prefixes at the moment of the claim, after the transaction opens', async () => {
  const ctx = await setupTest();
  const step = await createTestStep(ctx.context);

  await queueTestAction(ctx.context, {
    step,
    tool: 'computer.run',
    actionHash: 'sha256:run-1',
    arguments: { command: 'ls' },
    decision: { outcome: 'allow', stage: 4, rule: { id: 'test-rule', revision: 1 } },
  });

  const reads = { count: 0 };

  const lease = await claimAction(ctx.context, {
    holder: 'runner-a',
    leaseMs: 60_000,
    readHeldToolPrefixes: () => {
      reads.count += 1;

      return [];
    },
  });

  expect([lease?.holder, reads.count]).toStrictEqual(['runner-a', 1]);
});

test('it claims no action of an exempt task while the spending stop stands', async () => {
  const ctx = await setupTest();
  const step = await createTestStep(ctx.context);

  await ctx.seed.action({ step });
  await ctx.pauseNixie();
  await ctx.exemptTask(step.lease.workID);

  await buildLogSeeder(ctx.context).spendStop();

  const lease = await claimAction(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  expect(lease).toBeNull();
});

test('it claims no action of a done task while nixie is paused', async () => {
  const ctx = await setupTest();
  const step = await createTestStep(ctx.context);

  await ctx.seed.action({ step });

  await writeStepCommit(ctx.context, step, { next: 'done', records: [], acknowledged: [] });

  await ctx.pauseNixie();

  const lease = await claimAction(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  expect(lease).toBeNull();
});

test('it claims no unstarted action of a task at its limit', async () => {
  const ctx = await setupTest();
  const step = await createTestStep(ctx.context);

  await ctx.seed.action({ step });
  await ctx.taskSeed.limitReached({ taskID: step.lease.workID, stepKey: step.stepKey });

  const lease = await claimAction(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  expect(lease).toBeNull();
});

test('it claims an action with a started attempt of a task at its limit', async () => {
  const ctx = await setupTest();
  const step = await createTestStep(ctx.context);
  const queued = await ctx.seed.pendingRetryScheduledAction({ step });

  await ctx.taskSeed.limitReached({ taskID: step.lease.workID, stepKey: step.stepKey });

  ctx.clock.advance(3_600_000);

  const lease = await claimAction(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  expect(lease?.workID).toBe(queued.action_id);
});

test('it claims the unstarted action of an end hook of a task that stopped at its limit', async () => {
  const ctx = await setupTest();
  const step = await createTestStep(ctx.context);

  const taskID = step.lease.workID;

  await writeStepCommit(ctx.context, step, { next: 'wait', records: [], acknowledged: [] });

  await ctx.taskSeed.limitReached({ taskID, stepKey: step.stepKey });

  await writeTaskControl(ctx.context, { taskID, control: 'stop' });

  await ctx.queueRunnerAction(taskID, `ended:stopped:${taskID}`);

  const lease = await claimAction(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  expect(lease?.holder).toBe('runner-a');
});

test('it claims no unstarted runner action of a task at its limit when a step queued it', async () => {
  const ctx = await setupTest();
  const step = await createTestStep(ctx.context);

  const taskID = step.lease.workID;

  await ctx.queueRunnerAction(taskID, step.stepKey);

  await writeStepCommit(ctx.context, step, { next: 'wait', records: [], acknowledged: [] });

  await ctx.taskSeed.limitReached({ taskID, stepKey: step.stepKey });

  const lease = await claimAction(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  expect(lease).toBeNull();
});

test('it claims no action of an end hook while nixie is paused', async () => {
  const ctx = await setupTest();
  const step = await createTestStep(ctx.context);

  const taskID = step.lease.workID;

  await writeStepCommit(ctx.context, step, { next: 'wait', records: [], acknowledged: [] });
  await writeTaskControl(ctx.context, { taskID, control: 'stop' });

  await ctx.queueRunnerAction(taskID, `ended:stopped:${taskID}`);
  await ctx.pauseNixie();

  const lease = await claimAction(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  expect(lease).toBeNull();
});
