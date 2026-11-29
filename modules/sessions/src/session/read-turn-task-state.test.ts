import { expect, test } from 'bun:test';
import { createAllowedAction } from '@heynixie/actions';
import {
  buildActionSeeder,
  buildMockLiftedCall,
  createTestStep,
  seedApprovedProposal,
  startTestBudgetedActions,
} from '@heynixie/actions/test-utils';
import { writeRecords } from '@heynixie/log';
import invariant from 'tiny-invariant';
import { readTurnTaskState } from './read-turn-task-state';

async function setupTest() {
  const actions = await startTestBudgetedActions();
  const step = await createTestStep(actions.context);

  const taskID = step.lease.workID;

  const seeded = async () => {
    const seed = buildActionSeeder(actions);

    await createAllowedAction(actions.context, buildMockLiftedCall(step, 6_000_000));

    const pending = await createAllowedAction(
      actions.context,
      buildMockLiftedCall(step, 7_000_000),
    );

    const approved = await createAllowedAction(
      actions.context,
      buildMockLiftedCall(step, 8_000_000),
    );

    invariant('shortID' in pending && 'shortID' in approved);

    await seedApprovedProposal(actions.context, approved.shortID);

    const done = await seed.doneAction({ step, tool: 'test.done' });
    const unknown = await seed.unknownAction({ step, tool: 'test.unknown' });

    return { pending, approved, done, unknown };
  };

  return {
    ...actions,
    step,
    taskID,
    seeded,
    writeInterrupted: () =>
      writeRecords(actions.context.log, [
        {
          kind: 'task.step_interrupted',
          definitions: { snapshotHash: 'sha256:test' },
          thread: taskID,
          payload: { taskID, stepKey: step.stepKey },
        },
      ]),
  };
}

test('#readTurnTaskState reads the pending and approved proposals, the done action and the unknown one for a rebuilt session', async () => {
  const ctx = await setupTest();
  const rows = await ctx.seeded();

  const body = await readTurnTaskState(ctx.context, {
    taskID: ctx.taskID,
    stepKey: ctx.step.stepKey,
    ownerName: 'Rowan',
    start: { kind: 'rebuild', reason: 'lost', lostSessionID: null },
  });

  expect(body?.split('\n')).toStrictEqual([
    'This is where the task stands in nixie’s records, which a summary may have lost.',
    'Proposals:',
    `- proposal ${rows.pending.shortID} (action): still waiting for Rowan’s answer, so do not act as if it were approved`,
    `- proposal ${rows.approved.shortID} (action): approved by Rowan`,
    'Actions:',
    expect.stringMatching(/^- action \S+ \(test\.buy\): queued, and not finished yet$/u),
    expect.stringMatching(/^- action \S+ \(test\.buy\): queued, and not finished yet$/u),
    `- action ${rows.done.action_id} (test.done): done`,
    `- action ${rows.unknown.action_id} (test.unknown): unknown: it may or may not have happened, so do not report it as done and do not repeat it`,
  ]);
});

test('#readTurnTaskState reads the proposals and actions that the interrupted step started for its rerun', async () => {
  const ctx = await setupTest();
  const rows = await ctx.seeded();

  await ctx.writeInterrupted();

  const body = await readTurnTaskState(ctx.context, {
    taskID: ctx.taskID,
    stepKey: ctx.step.stepKey,
    ownerName: null,
    start: null,
  });

  expect(body).toContain(`proposal ${rows.pending.shortID} (action): still waiting for the owner`);
  expect(body).toContain(`action ${rows.unknown.action_id} (test.unknown): unknown`);
});

test('#readTurnTaskState reads nothing for a resumed turn of a step that no restart interrupted', async () => {
  const ctx = await setupTest();

  await ctx.seeded();

  const body = await readTurnTaskState(ctx.context, {
    taskID: ctx.taskID,
    stepKey: ctx.step.stepKey,
    ownerName: null,
    start: null,
  });

  expect(body).toBeNull();
});
