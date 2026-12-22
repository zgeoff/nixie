import { expect, onTestFinished, test } from 'bun:test';
import { join } from 'node:path';
import { readRecords } from '@heynixie/log/records';
import type { FaultPointID } from '@heynixie/tasks/runner';
import { setFaultPointHandler, writeStepCommit } from '@heynixie/tasks/runner';
import { LeaseLostError, claimTask, writeTaskControl } from '@heynixie/tasks/task';
import invariant from 'tiny-invariant';
import { createTestStep } from '../test-utils/create-test-step';
import { queueTestAction } from '../test-utils/queue-test-action';
import { startTestActions } from '../test-utils/start-test-actions';
import type { ActionsTables } from '../types';
import { buildActionHash } from './build-action-hash';

async function setupTest() {
  const actions = await startTestActions();

  return { ...actions, db: actions.writer.db.$extendTables<ActionsTables>() };
}

test('it queues an allowed call as a pending action due at once', async () => {
  const ctx = await setupTest();
  const step = await createTestStep(ctx.context);

  const queued = await queueTestAction(ctx.context, {
    step,
    tool: 'test.send',
    actionHash: 'sha256:send-1',
    arguments: { to: 'team', body: 'the weekly summary' },
    decision: { outcome: 'allow', stage: 4, rule: { id: 'test-rule', revision: 1 } },
  });

  const action = await ctx.db.selectFrom('actions').selectAll().executeTakeFirstOrThrow();

  expect(queued).toStrictEqual({ actionID: action.action_id, status: 'pending', isRepeat: false });

  expect(action).toMatchObject({
    task_id: step.lease.workID,
    step_key: `${step.lease.workID}:1`,
    action_hash: 'sha256:send-1',
    tool: 'test.send',
    status: 'pending',
    attempt_count: 0,
    attempt_open: 0,
    next_attempt_at: 1_000_000,
  });
});

test('it records the decision and keeps the arguments in the erasable fields', async () => {
  const ctx = await setupTest();
  const step = await createTestStep(ctx.context);

  await queueTestAction(ctx.context, {
    step,
    tool: 'test.send',
    actionHash: 'sha256:send-1',
    arguments: { to: 'team', body: 'the weekly summary' },
    decision: { outcome: 'allow', stage: 4, rule: { id: 'test-rule', revision: 1 } },
  });

  const entries = await readRecords(ctx.context.log, { afterSequence: 2 });

  expect(entries.map((entry) => entry.record)).toMatchObject([
    {
      kind: 'action.queued',
      thread: step.lease.workID,
      decision: { outcome: 'allow', stage: 4, rule: { id: 'test-rule', revision: 1 } },
      erasable: {
        status: 'readable',
        fields: { arguments: { to: 'team', body: 'the weekly summary' } },
      },
    },
  ]);
});

test('it refuses a call the decision point did not allow', async () => {
  const ctx = await setupTest();
  const step = await createTestStep(ctx.context);

  const create = queueTestAction(ctx.context, {
    step,
    tool: 'test.send',
    actionHash: 'sha256:send-1',
    arguments: { to: 'team', body: 'the weekly summary' },
    decision: { outcome: 'ask', stage: 9, rule: null },
  });

  await create.catch(() => {});

  await expect(create).rejects.toThrowWithMessage(
    Error,
    'a call the decision point answered ask queues nothing',
  );
});

test('it returns the earlier action for a repeat call under the same step key', async () => {
  const ctx = await setupTest();
  const step = await createTestStep(ctx.context);

  const first = await queueTestAction(ctx.context, {
    step,
    tool: 'test.send',
    actionHash: 'sha256:send-1',
    arguments: { to: 'team', body: 'the weekly summary' },
    decision: { outcome: 'allow', stage: 4, rule: { id: 'test-rule', revision: 1 } },
  });

  await ctx.db.updateTable('actions').set({ status: 'done' }).execute();

  const repeat = await queueTestAction(ctx.context, {
    step,
    tool: 'test.send',
    actionHash: 'sha256:send-1',
    arguments: { to: 'team', body: 'the weekly summary' },
    decision: { outcome: 'allow', stage: 4, rule: { id: 'test-rule', revision: 1 } },
  });

  expect(repeat).toStrictEqual({ actionID: first.actionID, status: 'done', isRepeat: true });
});

test('it returns the earlier action for a repeat call while that action is pending', async () => {
  const ctx = await setupTest();
  const step = await createTestStep(ctx.context);

  const first = await queueTestAction(ctx.context, {
    step,
    tool: 'test.send',
    actionHash: 'sha256:send-1',
    arguments: { to: 'team', body: 'the weekly summary' },
    decision: { outcome: 'allow', stage: 4, rule: { id: 'test-rule', revision: 1 } },
  });

  const repeat = await queueTestAction(ctx.context, {
    step: { ...step, stepKey: `${step.lease.workID}:2` },
    tool: 'test.send',
    actionHash: 'sha256:send-1',
    arguments: { to: 'team', body: 'the weekly summary' },
    decision: { outcome: 'allow', stage: 4, rule: { id: 'test-rule', revision: 1 } },
  });

  expect(repeat).toStrictEqual({ actionID: first.actionID, status: 'pending', isRepeat: true });
});

test('it returns the earlier action for a repeat call while that action is unknown', async () => {
  const ctx = await setupTest();
  const step = await createTestStep(ctx.context);

  const first = await queueTestAction(ctx.context, {
    step,
    tool: 'test.send',
    actionHash: 'sha256:send-1',
    arguments: { to: 'team', body: 'the weekly summary' },
    decision: { outcome: 'allow', stage: 4, rule: { id: 'test-rule', revision: 1 } },
  });

  await ctx.db.updateTable('actions').set({ status: 'unknown' }).execute();

  const repeat = await queueTestAction(ctx.context, {
    step: { ...step, stepKey: `${step.lease.workID}:2` },
    tool: 'test.send',
    actionHash: 'sha256:send-1',
    arguments: { to: 'team', body: 'the weekly summary' },
    decision: { outcome: 'allow', stage: 4, rule: { id: 'test-rule', revision: 1 } },
  });

  expect(repeat).toStrictEqual({ actionID: first.actionID, status: 'unknown', isRepeat: true });
});

test('it queues a new action when the same call settled under an earlier step', async () => {
  const ctx = await setupTest();
  const step = await createTestStep(ctx.context);

  const first = await queueTestAction(ctx.context, {
    step,
    tool: 'test.send',
    actionHash: 'sha256:send-1',
    arguments: { to: 'team', body: 'the weekly summary' },
    decision: { outcome: 'allow', stage: 4, rule: { id: 'test-rule', revision: 1 } },
  });

  await ctx.db.updateTable('actions').set({ status: 'done' }).execute();

  const next = await queueTestAction(ctx.context, {
    step: { ...step, stepKey: `${step.lease.workID}:2` },
    tool: 'test.send',
    actionHash: 'sha256:send-1',
    arguments: { to: 'team', body: 'the weekly summary' },
    decision: { outcome: 'allow', stage: 4, rule: { id: 'test-rule', revision: 1 } },
  });

  expect(next.isRepeat).toBeFalse();
  expect(next.actionID).not.toBe(first.actionID);
});

test('it returns the cancelled action to the rerun of the step that a stop ended', async () => {
  const ctx = await setupTest();
  const step = await createTestStep(ctx.context);

  const first = await queueTestAction(ctx.context, {
    step,
    tool: 'test.send',
    actionHash: 'sha256:send-1',
    arguments: { to: 'team', body: 'the weekly summary' },
    decision: { outcome: 'allow', stage: 4, rule: { id: 'test-rule', revision: 1 } },
  });

  await writeTaskControl(ctx.context, { taskID: step.lease.workID, control: 'stop' });
  await writeTaskControl(ctx.context, { taskID: step.lease.workID, control: 'restart' });

  const rerun = await claimTask(ctx.context, { holder: 'step-runner', leaseMs: 60_000 });

  invariant(rerun);

  const next = await queueTestAction(ctx.context, {
    step: rerun,
    tool: 'test.send',
    actionHash: 'sha256:send-1',
    arguments: { to: 'team', body: 'the weekly summary' },
    decision: { outcome: 'allow', stage: 4, rule: { id: 'test-rule', revision: 1 } },
  });

  expect(rerun.stepKey).toBe(step.stepKey);
  expect(next).toStrictEqual({ actionID: first.actionID, status: 'pending', isRepeat: true });
});

test('it queues a new action for the same call in a later step than the one a stop ended', async () => {
  const ctx = await setupTest();
  const step = await createTestStep(ctx.context);

  const first = await queueTestAction(ctx.context, {
    step,
    tool: 'test.send',
    actionHash: 'sha256:send-1',
    arguments: { to: 'team', body: 'the weekly summary' },
    decision: { outcome: 'allow', stage: 4, rule: { id: 'test-rule', revision: 1 } },
  });

  await writeTaskControl(ctx.context, { taskID: step.lease.workID, control: 'stop' });
  await writeTaskControl(ctx.context, { taskID: step.lease.workID, control: 'restart' });

  const rerun = await claimTask(ctx.context, { holder: 'step-runner', leaseMs: 60_000 });

  invariant(rerun);

  await writeStepCommit(ctx.context, rerun, { next: 'continue', records: [], acknowledged: [] });

  const later = await claimTask(ctx.context, { holder: 'step-runner', leaseMs: 60_000 });

  invariant(later);

  const next = await queueTestAction(ctx.context, {
    step: later,
    tool: 'test.send',
    actionHash: 'sha256:send-1',
    arguments: { to: 'team', body: 'the weekly summary' },
    decision: { outcome: 'allow', stage: 4, rule: { id: 'test-rule', revision: 1 } },
  });

  expect(next.isRepeat).toBeFalse();
  expect(next.actionID).not.toBe(first.actionID);
});

test('it queues nothing once the step lost its lease', async () => {
  const ctx = await setupTest();
  const step = await createTestStep(ctx.context);

  ctx.clock.advance(step.lease.expiresAt - ctx.clock.now());

  const create = queueTestAction(ctx.context, {
    step,
    tool: 'test.send',
    actionHash: 'sha256:send-1',
    arguments: { to: 'team', body: 'the weekly summary' },
    decision: { outcome: 'allow', stage: 4, rule: { id: 'test-rule', revision: 1 } },
  });

  await create.catch(() => {});

  const actions = await ctx.db.selectFrom('actions').select('action_id').execute();

  await expect(create).rejects.toThrow(LeaseLostError);

  expect(actions).toStrictEqual([]);
});

test('it reaches queue.commit.before and queue.commit.after around the queue', async () => {
  const ctx = await setupTest();
  const step = await createTestStep(ctx.context);

  const reached: FaultPointID[] = [];

  setFaultPointHandler((id) => {
    reached.push(id);
  });

  onTestFinished(() => {
    setFaultPointHandler(null);
  });

  await queueTestAction(ctx.context, {
    step,
    tool: 'test.send',
    actionHash: 'sha256:send-1',
    arguments: { to: 'team', body: 'the weekly summary' },
    decision: { outcome: 'allow', stage: 4, rule: { id: 'test-rule', revision: 1 } },
  });

  expect(reached).toStrictEqual(['queue.commit.before', 'queue.commit.after']);
});

test('it leaves no queue fault point in a release bundle', async () => {
  const build = await Bun.build({
    entrypoints: [join(import.meta.dir, 'create-allowed-action.ts')],
    target: 'bun',
    define: { NIXIE_TEST_BUILD: 'false' },
  });

  const texts = await Promise.all(build.outputs.map((output) => output.text()));

  expect(texts.join('\n')).not.toInclude('queue.commit.');
});

test('it keeps both queue fault points in a test bundle', async () => {
  const build = await Bun.build({
    entrypoints: [join(import.meta.dir, 'create-allowed-action.ts')],
    target: 'bun',
    define: { NIXIE_TEST_BUILD: 'true' },
  });

  const texts = await Promise.all(build.outputs.map((output) => output.text()));

  expect(texts.join('\n')).toIncludeMultiple(['queue.commit.before', 'queue.commit.after']);
});

test('it queues nothing for the rerun of a step whose action holds the hash from before destinations joined it', async () => {
  const ctx = await setupTest();
  const step = await createTestStep(ctx.context);

  const first = await queueTestAction(ctx.context, {
    step,
    tool: 'test.send',
    actionHash: buildActionHash('test.send', { to: 'team' }),
    arguments: { to: 'team' },
    decision: { outcome: 'allow', stage: 4, rule: { id: 'test-rule', revision: 1 } },
  });

  const rerun = await queueTestAction(ctx.context, {
    step,
    tool: 'test.send',
    actionHash: 'a-hash-that-covers-destinations-and-the-deadline',
    arguments: { to: 'team' },
    decision: { outcome: 'allow', stage: 4, rule: { id: 'test-rule', revision: 1 } },
  });

  const actions = await ctx.db.selectFrom('actions').select('action_id').execute();

  expect(rerun).toStrictEqual({ actionID: first.actionID, status: 'pending', isRepeat: true });
  expect(actions).toHaveLength(1);
});

test('it returns the action that an earlier step of the turn settled, when the call names the steps of its turn', async () => {
  const ctx = await setupTest();
  const step = await createTestStep(ctx.context);

  const first = await queueTestAction(ctx.context, {
    step,
    tool: 'test.send',
    actionHash: 'sha256:send-1',
    arguments: { to: 'team', body: 'the weekly summary' },
    decision: { outcome: 'allow', stage: 4, rule: { id: 'test-rule', revision: 1 } },
  });

  await ctx.db.updateTable('actions').set({ status: 'done' }).execute();

  const repeat = await queueTestAction(ctx.context, {
    step: { ...step, stepKey: `${step.lease.workID}:3` },
    tool: 'test.send',
    actionHash: 'sha256:send-1',
    arguments: { to: 'team', body: 'the weekly summary' },
    decision: { outcome: 'allow', stage: 4, rule: { id: 'test-rule', revision: 1 } },
    turnStepKeys: [step.stepKey, `${step.lease.workID}:2`, `${step.lease.workID}:3`],
  });

  expect(repeat).toStrictEqual({ actionID: first.actionID, status: 'done', isRepeat: true });
});

test('it queues a new action when the settled one came from a step outside the turn', async () => {
  const ctx = await setupTest();
  const step = await createTestStep(ctx.context);

  const first = await queueTestAction(ctx.context, {
    step,
    tool: 'test.send',
    actionHash: 'sha256:send-1',
    arguments: { to: 'team', body: 'the weekly summary' },
    decision: { outcome: 'allow', stage: 4, rule: { id: 'test-rule', revision: 1 } },
  });

  await ctx.db.updateTable('actions').set({ status: 'done' }).execute();

  const next = await queueTestAction(ctx.context, {
    step: { ...step, stepKey: `${step.lease.workID}:3` },
    tool: 'test.send',
    actionHash: 'sha256:send-1',
    arguments: { to: 'team', body: 'the weekly summary' },
    decision: { outcome: 'allow', stage: 4, rule: { id: 'test-rule', revision: 1 } },
    turnStepKeys: [`${step.lease.workID}:2`, `${step.lease.workID}:3`],
  });

  expect(next.isRepeat).toBeFalse();
  expect(next.actionID).not.toBe(first.actionID);
});
