import { expect, test } from 'bun:test';
import { readRecords } from '@heynixie/log/records';
import { writeStepCommit } from '@heynixie/tasks/runner';
import { writeTaskControl } from '@heynixie/tasks/task';
import { buildActionSeeder } from '../test-utils/build-action-seeder';
import { createTestStep } from '../test-utils/create-test-step';
import { runStalledAttempt } from '../test-utils/run-stalled-attempt';
import { startTestActions } from '../test-utils/start-test-actions';
import { probeActionWantingTap } from './probe-action-wanting-tap';

async function setupTest() {
  const actions = await startTestActions();

  return { ...actions, seed: buildActionSeeder(actions) };
}

test('it wants a tap for a queued action that has not started', async () => {
  const ctx = await setupTest();
  const step = await createTestStep(ctx.context);
  const action = await ctx.seed.action({ step });
  const isWanted = await probeActionWantingTap(ctx.writer.db, action.action_id, 0);

  expect(isWanted).toBe(true);
});

test('it wants a tap for an action whose attempt is open', async () => {
  const ctx = await setupTest();
  const step = await createTestStep(ctx.context);
  const action = await ctx.seed.action({ step });

  await runStalledAttempt(ctx);

  const isWanted = await probeActionWantingTap(ctx.writer.db, action.action_id, 0);

  expect(isWanted).toBe(true);
});

test('it wants no tap for an action whose task paused before its first attempt', async () => {
  const ctx = await setupTest();
  const step = await createTestStep(ctx.context);
  const action = await ctx.seed.action({ step });

  await writeTaskControl(ctx.context, { taskID: step.lease.workID, control: 'pause' });
  await writeStepCommit(ctx.context, step, { next: 'wait', records: [], acknowledged: [] });

  const isWanted = await probeActionWantingTap(ctx.writer.db, action.action_id, 0);

  expect(isWanted).toBe(false);
});

test('it wants no tap for a pause since the tap even when the task resumed', async () => {
  const ctx = await setupTest();
  const step = await createTestStep(ctx.context);
  const action = await ctx.seed.action({ step });

  await writeTaskControl(ctx.context, { taskID: step.lease.workID, control: 'pause' });
  await writeStepCommit(ctx.context, step, { next: 'wait', records: [], acknowledged: [] });
  await writeTaskControl(ctx.context, { taskID: step.lease.workID, control: 'resume' });

  const isWanted = await probeActionWantingTap(ctx.writer.db, action.action_id, 0);

  expect(isWanted).toBe(false);
});

test('it wants a tap for a resumed task whose pause came before the tap', async () => {
  const ctx = await setupTest();
  const step = await createTestStep(ctx.context);
  const action = await ctx.seed.action({ step });

  await writeTaskControl(ctx.context, { taskID: step.lease.workID, control: 'pause' });
  await writeStepCommit(ctx.context, step, { next: 'wait', records: [], acknowledged: [] });
  await writeTaskControl(ctx.context, { taskID: step.lease.workID, control: 'resume' });

  const records = await readRecords(ctx.context.log, {
    afterSequence: 0,
    order: 'newest',
    limit: 1,
  });

  const isWanted = await probeActionWantingTap(
    ctx.writer.db,
    action.action_id,
    records[0]?.record.sequence ?? 0,
  );

  expect(isWanted).toBe(true);
});

test('it wants no tap for an action that a stop cancelled', async () => {
  const ctx = await setupTest();
  const step = await createTestStep(ctx.context);
  const action = await ctx.seed.action({ step });

  await writeTaskControl(ctx.context, { taskID: step.lease.workID, control: 'stop' });

  const isWanted = await probeActionWantingTap(ctx.writer.db, action.action_id, 0);

  expect(isWanted).toBe(false);
});

test('it wants no tap for an action with an outcome', async () => {
  const ctx = await setupTest();
  const step = await createTestStep(ctx.context);
  const action = await ctx.seed.doneAction({ step });
  const isWanted = await probeActionWantingTap(ctx.writer.db, action.action_id, 0);

  expect(isWanted).toBe(false);
});

test('it wants no tap for an action that no row holds', async () => {
  const ctx = await setupTest();
  const isWanted = await probeActionWantingTap(ctx.writer.db, 'no-such-action', 0);

  expect(isWanted).toBe(false);
});
