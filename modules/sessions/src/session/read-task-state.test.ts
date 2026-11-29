import { expect, test } from 'bun:test';
import { createAllowedAction } from '@heynixie/actions';
import {
  buildActionSeeder,
  buildMockLiftedCall,
  createTestStep,
  seedApprovedProposal,
  seedDeclinedProposal,
  startTestBudgetedActions,
} from '@heynixie/actions/test-utils';
import invariant from 'tiny-invariant';
import { readTaskState } from './read-task-state';

async function setupTest() {
  const actions = await startTestBudgetedActions();
  const step = await createTestStep(actions.context);

  return { ...actions, step, taskID: step.lease.workID, seed: buildActionSeeder(actions) };
}

test('#readTaskState reads the pending and approved proposals and each action of a task', async () => {
  const ctx = await setupTest();

  await createAllowedAction(ctx.context, buildMockLiftedCall(ctx.step, 6_000_000));

  const pending = await createAllowedAction(ctx.context, buildMockLiftedCall(ctx.step, 7_000_000));
  const approved = await createAllowedAction(ctx.context, buildMockLiftedCall(ctx.step, 8_000_000));

  invariant('shortID' in pending && 'shortID' in approved);

  await seedApprovedProposal(ctx.context, approved.shortID);

  await ctx.seed.doneAction({ step: ctx.step, tool: 'test.done' });
  await ctx.seed.unknownAction({ step: ctx.step, tool: 'test.unknown' });

  const state = await readTaskState(ctx.context, { taskID: ctx.taskID, scope: { kind: 'task' } });

  expect([
    state.proposals.map((proposal) => [proposal.shortID, proposal.state]),
    state.actions.map((action) => [action.tool, action.status]),
  ]).toStrictEqual([
    [
      [pending.shortID, 'pending'],
      [approved.shortID, 'approved'],
    ],
    [
      ['test.buy', 'pending'],
      ['test.buy', 'pending'],
      ['test.done', 'done'],
      ['test.unknown', 'unknown'],
    ],
  ]);
});

test('#readTaskState reads a proposal that the owner declined', async () => {
  const ctx = await setupTest();

  await createAllowedAction(ctx.context, buildMockLiftedCall(ctx.step, 6_000_000));

  const asked = await createAllowedAction(ctx.context, buildMockLiftedCall(ctx.step, 7_000_000));

  invariant('shortID' in asked);

  await seedDeclinedProposal(ctx.context, asked.shortID);

  const state = await readTaskState(ctx.context, { taskID: ctx.taskID, scope: { kind: 'task' } });

  expect(state.proposals.map((proposal) => [proposal.shortID, proposal.state])).toStrictEqual([
    [asked.shortID, 'declined'],
  ]);
});

test('#readTaskState keeps every proposal and action of a task with dozens of them', async () => {
  const ctx = await setupTest();

  await createAllowedAction(ctx.context, buildMockLiftedCall(ctx.step, 6_000_000));

  const asked = await createAllowedAction(ctx.context, buildMockLiftedCall(ctx.step, 7_000_000));

  invariant('shortID' in asked);

  await ctx.seed.unknownAction({ step: ctx.step, tool: 'test.unknown' });

  for (let count = 0; count < 25; count += 1) {
    await ctx.seed.doneAction({ step: ctx.step, tool: 'test.done' });
  }

  const state = await readTaskState(ctx.context, { taskID: ctx.taskID, scope: { kind: 'task' } });

  expect([
    state.proposals.map((proposal) => proposal.shortID),
    state.actions.filter((action) => action.status === 'unknown').length,
    state.actions.length,
  ]).toStrictEqual([[asked.shortID], 1, 27]);
});

test('#readTaskState reads an action with an automatic retry after an ambiguous attempt as unknown', async () => {
  const ctx = await setupTest();

  await ctx.seed.ambiguousRetryAction({ step: ctx.step, tool: 'test.retry' });

  const state = await readTaskState(ctx.context, { taskID: ctx.taskID, scope: { kind: 'task' } });

  expect(state.actions).toStrictEqual([
    { id: expect.any(String), tool: 'test.retry', status: 'unknown' },
  ]);
});

test('#readTaskState reads only the actions of the step and the proposals after its start', async () => {
  const ctx = await setupTest();

  await createAllowedAction(ctx.context, buildMockLiftedCall(ctx.step, 6_000_000));

  const asked = await createAllowedAction(ctx.context, buildMockLiftedCall(ctx.step, 7_000_000));

  invariant('shortID' in asked);

  const state = await readTaskState(ctx.context, {
    taskID: ctx.taskID,
    scope: { kind: 'step', stepKey: 'another-step', startSequence: ctx.step.startSequence },
  });

  const later = await readTaskState(ctx.context, {
    taskID: ctx.taskID,
    scope: { kind: 'step', stepKey: ctx.step.stepKey, startSequence: Number.MAX_SAFE_INTEGER },
  });

  expect([
    state.proposals.map((proposal) => proposal.shortID),
    state.actions,
    later.proposals,
  ]).toStrictEqual([[asked.shortID], [], []]);
});

test('#readTaskState names an action by a short ID, never by its UUID', async () => {
  const ctx = await setupTest();
  const queued = await createAllowedAction(ctx.context, buildMockLiftedCall(ctx.step, 6_000_000));

  invariant('actionID' in queued);

  const state = await readTaskState(ctx.context, { taskID: ctx.taskID, scope: { kind: 'task' } });

  expect(state.actions).toStrictEqual([
    { id: expect.stringMatching(/^[a-z0-9]{10}$/u), tool: 'test.buy', status: 'pending' },
  ]);
});
