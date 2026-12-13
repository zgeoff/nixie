import { expect, test } from 'bun:test';
import { createAllowedAction } from '@heynixie/actions';
import {
  buildActionSeeder,
  buildMockPurchaseCall,
  createTestStep,
  seedApprovedProposal,
  seedAskedAction,
  seedDeclinedProposal,
  startTestActions,
} from '@heynixie/actions/test-utils';
import invariant from 'tiny-invariant';
import { readTaskState } from './read-task-state';

async function setupTest() {
  const actions = await startTestActions();
  const step = await createTestStep(actions.context);

  const query = {
    taskID: step.lease.workID,
    stepKey: step.stepKey,
    startSequence: step.startSequence,
  };

  return { ...actions, step, query, seed: buildActionSeeder(actions) };
}

test('it reads the pending and approved proposals and each action of a step', async () => {
  const ctx = await setupTest();

  await createAllowedAction(ctx.context, buildMockPurchaseCall(ctx.step, 6_000_000));

  const pending = await seedAskedAction(ctx.context, buildMockPurchaseCall(ctx.step, 7_000_000));
  const approved = await seedAskedAction(ctx.context, buildMockPurchaseCall(ctx.step, 8_000_000));

  await seedApprovedProposal(ctx.context, approved.shortID);

  await ctx.seed.doneAction({ step: ctx.step, tool: 'test.done' });
  await ctx.seed.unknownAction({ step: ctx.step, tool: 'test.unknown' });

  const state = await readTaskState(ctx.context, ctx.query);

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

test('it reads a proposal that the owner declined', async () => {
  const ctx = await setupTest();

  await createAllowedAction(ctx.context, buildMockPurchaseCall(ctx.step, 6_000_000));

  const asked = await seedAskedAction(ctx.context, buildMockPurchaseCall(ctx.step, 7_000_000));

  await seedDeclinedProposal(ctx.context, asked.shortID);

  const state = await readTaskState(ctx.context, ctx.query);

  expect(state.proposals.map((proposal) => [proposal.shortID, proposal.state])).toStrictEqual([
    [asked.shortID, 'declined'],
  ]);
});

test('it keeps every proposal and action of a step with dozens of them', async () => {
  const ctx = await setupTest();

  await createAllowedAction(ctx.context, buildMockPurchaseCall(ctx.step, 6_000_000));

  const asked = await seedAskedAction(ctx.context, buildMockPurchaseCall(ctx.step, 7_000_000));

  await ctx.seed.unknownAction({ step: ctx.step, tool: 'test.unknown' });

  for (let count = 0; count < 25; count += 1) {
    await ctx.seed.doneAction({ step: ctx.step, tool: 'test.done' });
  }

  const state = await readTaskState(ctx.context, ctx.query);

  expect([
    state.proposals.map((proposal) => proposal.shortID),
    state.actions.filter((action) => action.status === 'unknown').length,
    state.actions.length,
  ]).toStrictEqual([[asked.shortID], 1, 27]);
});

test('it reads an action with an automatic retry after an ambiguous attempt as unknown', async () => {
  const ctx = await setupTest();

  await ctx.seed.ambiguousRetryAction({ step: ctx.step, tool: 'test.retry' });

  const state = await readTaskState(ctx.context, ctx.query);

  expect(state.actions).toStrictEqual([
    { id: expect.any(String), tool: 'test.retry', status: 'unknown' },
  ]);
});

test('it reads only the actions of the step and the proposals after its start', async () => {
  const ctx = await setupTest();

  await createAllowedAction(ctx.context, buildMockPurchaseCall(ctx.step, 6_000_000));

  const asked = await seedAskedAction(ctx.context, buildMockPurchaseCall(ctx.step, 7_000_000));

  const state = await readTaskState(ctx.context, {
    ...ctx.query,
    stepKey: 'another-step',
  });

  const later = await readTaskState(ctx.context, {
    ...ctx.query,
    startSequence: Number.MAX_SAFE_INTEGER,
  });

  expect([
    state.proposals.map((proposal) => proposal.shortID),
    state.actions,
    later.proposals,
  ]).toStrictEqual([[asked.shortID], [], []]);
});

test('it names an action by a short ID, never by its UUID', async () => {
  const ctx = await setupTest();
  const queued = await createAllowedAction(ctx.context, buildMockPurchaseCall(ctx.step, 6_000_000));

  invariant('actionID' in queued);

  const state = await readTaskState(ctx.context, ctx.query);

  expect(state.actions).toStrictEqual([
    { id: expect.stringMatching(/^[a-z0-9]{10}$/u), tool: 'test.buy', status: 'pending' },
  ]);
});
