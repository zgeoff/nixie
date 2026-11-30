import { expect, test } from 'bun:test';
import { createAllowedAction } from '@heynixie/actions';
import {
  buildActionSeeder,
  buildMockLiftedCall,
  createTestStep,
  seedApprovedProposal,
  seedInterruptedStep,
  startTestBudgetedActions,
} from '@heynixie/actions/test-utils';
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

    await seed.doneAction({ step, tool: 'test.done' });
    await seed.unknownAction({ step, tool: 'test.unknown' });

    return { pending, approved };
  };

  return {
    ...actions,
    step,
    taskID,
    seeded,
    interruptStep: () => seedInterruptedStep(actions, step),
  };
}

test('#readTurnTaskState reads the proposals and actions of the task for a rebuilt session', async () => {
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
    expect.stringMatching(/^- action [a-z0-9]{10} \(test\.buy\): queued, and not finished yet$/u),
    expect.stringMatching(/^- action [a-z0-9]{10} \(test\.buy\): queued, and not finished yet$/u),
    expect.stringMatching(/^- action [a-z0-9]{10} \(test\.done\): done$/u),
    expect.stringMatching(
      /^- action [a-z0-9]{10} \(test\.unknown\): unknown: it may or may not have happened, so do not report it as done and do not repeat it$/u,
    ),
  ]);
});

test('#readTurnTaskState reads the proposals and actions that the interrupted step started for its rerun', async () => {
  const ctx = await setupTest();
  const rows = await ctx.seeded();

  await ctx.interruptStep();

  const body = await readTurnTaskState(ctx.context, {
    taskID: ctx.taskID,
    stepKey: ctx.step.stepKey,
    ownerName: 'Rowan',
    start: null,
  });

  expect(body?.split('\n')).toStrictEqual([
    'This is where the task stands in nixie’s records, which a summary may have lost.',
    'Proposals:',
    `- proposal ${rows.pending.shortID} (action): still waiting for Rowan’s answer, so do not act as if it were approved`,
    `- proposal ${rows.approved.shortID} (action): approved by Rowan`,
    'Actions:',
    expect.stringMatching(/^- action [a-z0-9]{10} \(test\.buy\): queued, and not finished yet$/u),
    expect.stringMatching(/^- action [a-z0-9]{10} \(test\.buy\): queued, and not finished yet$/u),
    expect.stringMatching(/^- action [a-z0-9]{10} \(test\.done\): done$/u),
    expect.stringMatching(
      /^- action [a-z0-9]{10} \(test\.unknown\): unknown: it may or may not have happened, so do not report it as done and do not repeat it$/u,
    ),
  ]);
});

test('#readTurnTaskState reads nothing for a resumed turn of a step that no restart interrupted', async () => {
  const ctx = await setupTest();

  await ctx.seeded();

  const body = await readTurnTaskState(ctx.context, {
    taskID: ctx.taskID,
    stepKey: ctx.step.stepKey,
    ownerName: 'the owner',
    start: null,
  });

  expect(body).toBeNull();
});
